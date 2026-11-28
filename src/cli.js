const { Command, Option } = require("commander");
const tune = require("../dist/tune.js");
const envmd = tune.envmd;
const ws = require("./ws.js");
const rpc = require("./rpc.js");
const path = require("path");
const fs = require("fs");
const os = require("os");
const cp = require("child_process");
const stream = require("stream");
const util = require("util");

// tune app - run web server from current directory serving index.html and making it availble to call ctx via websocket
// tune ps - list of executing agents or the ones finished
// tune spawn - spawn an agent
// tune kill - kill/stop agent
// tune serve - tune manage server, run in background and spawn agents 
// tune  - execute call/file and quit
// tune rpc - run rpc server

function getHome() {
  return path.resolve(path.normalize((process.env.TUNE_HOME || "~/.tune")
    .replace("~", os.homedir())));
}


function readStdin() {
  return new Promise((resolve, reject) => {
    if (process.stdin.isTTY) return resolve("");
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", chunk => data += chunk);
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", reject);
  });
}

function parseToolArgs(argv) {
  return argv.reduce((memo, item) => {
    if (!item.startsWith("--")) return memo;
    const arg = item.slice(2);
    const eq = arg.indexOf("=");
    if (eq === -1) {
      memo[arg] = true;
      return memo;
    }
    const key = arg.slice(0, eq);
    const value = arg.slice(eq + 1);
    memo[key] = value;
    return memo;
  }, {});
}

function parseSet(set) {
  return (set || []).reduce((memo, item) => {
    const [key, value] = item.split("=");
    memo[key] = value
    return memo
  }, {})
}
async function initConfig({ force }) {
  let stdout, stderr, _i;
  const homedir = getHome();
  if (!force && fs.existsSync(homedir)) return;
  console.error("[tune] initialize " + homedir);
  fs.mkdirSync(homedir, {
    recursive: true
  });
  console.error("[tune] copying files");
  fs.cpSync(path.resolve(__dirname, "../config"), path.resolve(homedir), { recursive: true });
  console.error("[tune] installing npm");
  try {
    stdout = cp.execSync("npm i", {
      cwd: homedir,
      encoding: "utf8"
    });
    if (stdout.trim()) console.error("[tune]", stdout.trim());
    //stderr.trim() ? console.error("[tune]", stderr.trim()) : undefined;
  } catch (err) {
    console.error(err)
  }
  console.error("[tune] done");
  console.error(`[tune] edit ${homedir}/.env and add OPENROUTER_KEY and other keys, change ${homedir}/tune.config.js to customize tune`);
}

async function suggest(params, ctx) {
  var node, _ref;
  var node;
  node = await ctx.resolve(params.query, {
    output: "all",
    match: "regex"
  });
  if (!node) {
    _ref = [];
  } else if (!Array.isArray(node)) {
    _ref = Array(node);
  } else {
    _ref = node;
  }
  node = _ref;
  return node.map((function(item) {
    return {
      name: item.name,
      dirname: item.dirname,
      source: item.source || item.fullname,
      fullname: item.fullname,
      basename: (item.fullname ? path.basename(item.fullname) : undefined),
      type: item.type
    }
  }));
}

async function remoteContext(name, params) {
  var server, node;
  var server;
  server = this;
  var node;
  node = await server.resolve({
    name: name,
    params: params
  });
  if (!node) return
  // backward compatible, remove in the future
  if (node.error) return

  node.read = (function() {
    return server.read({
      name: name,
      params: params
    });
  });
  node.exec = (function() {
    return server.exec({
      name: name,
      params: params
    });
  });
  return node;
}

async function runRpc({ debug, context }) {
  var inStream, outStream, debugStream, ctx, server;
  inStream = stream.Readable.toWeb(process.stdin);
  outStream = stream.Writable.toWeb(process.stdout);
  debugStream = ((typeof debug === "string") ? fs.createWriteStream(debug, {
    flags: "a"
  }) : undefined);
  ctx = await initContext({ context });
  let cleanCtx = ctx.clone()
  server = rpc.jsonrpc({
    inStream: inStream,
    outStream: outStream,
    debug: ((typeof debug === "string") ? (function() {
      var _i;
      var args = 1 <= arguments.length ? [].slice.call(arguments, 0, _i = arguments.length - 0) : (_i = 0, []);
      return debugStream.write(args.join(" ") + "\n", "utf8");
    }) : true),
    name: "server"
  }, {
      init: (async function(methods) {
        if ((-1 !== methods.indexOf("resolve"))) ctx.use(remoteContext.bind(server));
        return;
      }),
      resolve: async function(name, params) {
        const node = await cleanCtx.resolve(name, params)
        delete node.exec
        delete node.read
        return node 
      },
      read: async function read(name) {
        const node = await cleanCtx.resolve(name)
        if (!node || node.type === 'image') {
          return ""
        }
        // todo binary
        return node.read()
      },
      write: async function write(name, content) {
        return cleanCtx.write(name, content)
      },
      exec: async function exec(name, params) {
        const node  = await cleanCtx.resolve(name)
        if (!node) {
          throw Error(`cant execute ${name} - not found`)
        }
        return node.exec(params, cleanCtx)
      },
      file2run: (async function(params, stream) {
        // backward compatibility
        let payload = params
        let args = {}
        if (params.payload) {
          payload = params.payload
          args = params.params
        }
        return ctx.file2run({
          ...payload, 
          errors: "message",
          stream
        }, args);
      }),
    suggest: (async function(params) {
      return suggest(params, ctx);
    })
  });
  // const node = await server.resolve("OLLAMA_URL")
  // console.log("node", node)
  return null;
}
async function run({ stop, params, silent, user, system, save, text , response, filename, context }) {
  const ctx = await initContext({ params, context });
  const res = await ctx.file2run({ user, system, save, text, response, errors: "message", stop, filename }, params);
  if (!silent) {
    console.log(res)
  }
}

async function readNode({ name, filename, silent, params, context }) {
  const ctx = await initContext({ params, context });
  const node = await ctx.resolve(name);
  if (!node) {
    throw Error(`variable not found: ${name}`);
  }
  if (typeof node.read !== "function") {
    throw Error(`node "${name}" (${node.type}) has no read method`);
  }
  const content = await node.read();
  if (!silent) {
    if (filename) {
      fs.writeFileSync(filename, content);
      console.log(`written to ${filename}`);
    } else {
      console.log(content);
    }
  }
}

async function execNode({ name, args, silent, params, context }) {
  const ctx = await initContext({ params, context });
  const node = await ctx.resolve(name);
  if (!node) {
    throw Error(`variable not found: ${name}`);
  }
  if (typeof node.exec !== "function") {
    throw Error(`node "${name}" (${node.type}) has no exec method`);
  }
  const stdinText = await readStdin();
  if (stdinText) {
    try {
      const parsed = JSON.parse(stdinText);
      args = { ...parsed, ...args };
    } catch {
      if (typeof args.text === "undefined") {
        args.text = stdinText;
      }
    }
  }
  const res = await node.exec(args, ctx);
  if (!silent && typeof res !== "undefined") {
    console.log(res);
  }
}

async function writeNode({ name, text, silent, params, context }) {
  const ctx = await initContext({ params, context });
  const stdinText = await readStdin();
  const content = text !== undefined ? text : stdinText;
  if (content === undefined || content === "") {
    throw Error(`no content provided: use --text or pipe via stdin`);
  }
  await ctx.write(name, content);
  if (!silent) {
    console.log(`written to ${name}`);
  }
}

async function resolveNode({ name, silent, params, type, match, output, context }) {
  const ctx = await initContext({ params, context });
  const node = await ctx.resolve(name, { type, match, output});
  if (!node) {
    throw Error(`variable not found: ${name}`);
  }
  if (!silent) {
    console.log(util.inspect(node, { depth: null, colors: process.stdout.isTTY }));
  }
}

function flatten(array) {
  return array.reduce((memo, item) => {
    if (Array.isArray(item)) {
      return memo.concat(item)
    }
    memo.push(item)
    return memo
  }, [])
}
async function initContext({ params = {}, context } = {}) {
  const home = getHome();
  const ctx = tune.makeContext({
    TUNE_HOME: home,
    ...params
  });
  const ctxName = path.resolve(context || path.join(home, "tune.config.js"));
  if (!fs.existsSync(ctxName)) {
    if (context) throw Error(`Context file not found: ${ctxName}`);
    return ctx;
  }

  let contextModule;
  const ext = path.extname(ctxName);
  if (ext === ".js" || ext === ".cjs") {
    contextModule = require(ctxName);
  } else if (ext === ".mjs") {
    contextModule = (await import(ctxName)).default;
  } else {
    throw Error(`Unsupported context file extension: ${ctxName}`);
  }

  if (typeof contextModule === "function") {
    return (await contextModule(ctx)) || ctx;
  }
  if (Array.isArray(contextModule)) {
    ctx.use(...contextModule.flat(Infinity));
    return ctx;
  }
  throw Error(`Context file export is not a function or array: ${ctxName}`);
}
async function main() {
  let version = "0.0.0";
  try {
    var pkg = require(path.resolve(__dirname, "../package.json"));
    version = pkg.version || "0.0.0"
  } catch (e) {
  }

  const program = new Command();

  program
    .name("tune")
    .description("Command Line Interface for Tune")
    .version(version)
    .helpOption(true)
    .option("--context <file>", "Context file (default: ~/.tune/tune.config.js)")
    .addHelpText("after", "\nEXAMPLES:\n  tune --system \"You are Groot\" --user \"Hi how are you?\"\n  tune --user \"continue the conversation\" --filename chat.chat --save\n  tune --set test=hello --user \"@test\" --system \"Echo assistant\"\n  echo \"hi how are you\" | tune\n  ls | tune --user \"is there any directory that reminds about ml? @text\"\n  tune rpc\n  tune init --force\n");

  program
    .command("gen", { isDefault: true })
    .description("start or continue ai conversation,\ndefault command")
    .argument("[user]", "user message, the same as --user", (value) => value.replace(/\\n/g, "\n"))
    .option("-u, --user <text>", "User message ", (value) => value.replace(/\\n/g, "\n"))
    .option("-s, --system <text>", "System prompt to use", (value) => value.replace(/\\n/g, "\n"))
    .option("-f, --filename <file>", "Chat file to load/save")
    .option("--save", "Save conversation to file")
    .addOption(new Option("--stop <mode>", "Stop condition", "assistant").choices(["assistant", "step"]).default("assistant"))
    .option("--text <content>", "chat file content, overwrites system message", (value) => value.replace(/\\n/g, "\n"))
    .addOption(new Option("-r, --response <type>", "response format").choices(["content", "json", "messages", "chat"]).default("content"))
    .option("--silent", "generate response but do not print it")
    .option("--set [params...]", "set a template variables, --set a=b --set c=d")
    .action(async (user, opts, cmd) => {
      opts = { ...opts, ...cmd.parent.opts() }
      opts.user ||= user
      opts.params = (opts.set || []).reduce((memo, item) => {
        const [key, value] = item.split("=");
        memo[key] = value
        return memo
      }, {})

      const stdinText = (await readStdin()).trim();
      if (stdinText) {
        if (opts.user) {
          opts.params.text ||= stdinText;
        } else {
          opts.user ||= stdinText;
        }
      }

      // console.log("gen ", opts)
      if (!opts.user && !opts.text && !opts.filename && !opts.system) {
        return cmd.help();
      }

      await initConfig(opts);
      await run(opts);
    })

  program
    .command("rpc")
    .description("Start rpc server mode over stdio")
    .option("-d, --debug [file]", "Enable debug output or write debug output to file")
    .action(async (opts, cmd) => {
      opts = { ...opts, ...cmd.parent.opts() }
      // console.log(opts)
      await initConfig(opts); // ensure config exists if needed
      await runRpc(opts);
    })

  program
    .command("ws")
    .description("Start static webserver with tune context available browser side")
    .option("-p, --port <port>", "port or socket to listen to", 8080)
    .option("-s, --static", "should it serve static files like index.html etc", true)
    .option("-r, --root <path>", "root directory for server", process.cwd())
    .action( async (opts, cmd) => {
      opts = { ...opts, ...cmd.parent.opts() }
      const { static, port, root, context } = opts
      
      await initConfig(opts);

      const ctx = await initContext({ context });
      ws({ port, static, root, ctx})
    })


  program
    .command("read")
    .description("Resolve a variable and call its read method, print output or write to --filename")
    .argument("<name>", "Variable name to resolve and read")
    .option("-f, --filename <file>", "Write output to file instead of printing")
    .option("--set [params...]", "set a template variables, --set a=b --set c=d")
    .action(async (name, opts, cmd) => {
      opts = { ...opts, ...cmd.parent.opts() };
      await initConfig(opts);
      await readNode({
        context: opts.context,
        name,
        filename: opts.filename,
        silent: opts.silent,
        params: parseSet(opts.set)
      });
    })

  program
    .command("exec")
    .description("Resolve a variable and call its exec method with --key=value args, or JSON from stdin")
    .argument("<name>", "Variable name to resolve and execute")
    .allowUnknownOption(true)
    .allowExcessArguments(true)
    .option("--set [params...]", "set a template variables, --set a=b --set c=d")
    .option("-f, --filename <file>", "Write output to file instead of printing")
    .action(async (name, opts, cmd) => {
      opts = { ...opts, ...cmd.parent.opts() };
      const rawArgs = cmd.parent.rawArgs;
      const execIndex = rawArgs.findIndex(arg => arg === "exec");
      const args = parseToolArgs(execIndex === -1 ? [] : rawArgs.slice(execIndex + 2));
      await initConfig(opts);
      await execNode({
        context: opts.context,
        filename: opts.filename,
        name,
        args,
        silent: opts.silent,
        params: parseSet(opts.set)
      });
    })

  program
    .command("write")
    .description("Write content from --text or stdin to a variable")
    .argument("<name>", "Variable name to write to")
    .option("-t, --text <content>", "Content to write (default: reads from stdin)")
    .option("--set [params...]", "set a template variables, --set a=b --set c=d")
    .option("-f, --filename <file>", "Write output to file instead of printing")
    .action(async (name, opts, cmd) => {
      opts = { ...opts, ...cmd.parent.opts() };
      await initConfig(opts);
      await writeNode({
        context: opts.context,
        filename: opts.filename,
        name,
        text: opts.text,
        silent: opts.silent,
        params: parseSet(opts.set)
      });
    })

  program
    .command("resolve")
    .description("Resolve a variable and print the node using util.inspect")
    .argument("<name>", "Variable name to resolve")
    .option("--set [params...]", "set a template variables, --set a=b --set c=d")
    .option("-f, --filename <file>", "Write output to file instead of printing")

    .addOption(new Option("--type <type>", "node type", "any").choices(["llm", "text", "image", "tool", "processor", "any"]).default("any"))
    .addOption(new Option("--match <match>", "is it exact or regex match", "exact").choices(["exact", "regex"]).default("exact"))
    .addOption(new Option("--output <output>", "how many results to return", "first").choices(["first", "all"]).default("first"))
    .action(async (name, opts, cmd) => {
      opts = { ...opts, ...cmd.parent.opts() };
      await initConfig(opts);
      await resolveNode({
        ...opts,
        name,
        params: parseSet(opts.set),
        context: opts.context
      });
    })

  program
    .command("init")
    .description("Initialize Tune config directory")
    .option("--force", "Force config initialization (with 'init')")
    .action(async (opts, cmd) => {
      opts = { ...opts, ...cmd.parent.opts() }
      await initConfig(opts);
    })

  try {
    await program.parseAsync(process.argv);
  }catch (e) {
    console.error(e.stack)
    process.exit(1)
  }
}

exports.rpc = rpc;
exports.main = main;
exports.run = run;
exports.ws = ws;
