const path = require("path")
const fs = require("fs");

const man = require("tune-sdk/man");
const models = require("tune-models")
const basics = require("tune-basic-toolset")
const tunefs = require("tune-fs")
const { current, writer } = tunefs

const dotenv = require("dotenv");

const cwd = process.cwd();
const paths = cwd.split(path.sep).reduce((memo, item) => {
  const last = memo.length ? memo[memo.length - 1] : undefined;
  memo.push(last ? path.resolve(last, item) : path.resolve(path.sep, item));
  return memo;
}, []);

// insert here you custom directories for tools and prompts etc
const dirs = [__dirname, ...paths];


module.exports = async (initialContext) => {
  let ctx = initialContext ? initialContext.clone() : tune.makeContext();
  let env = {};

  for (const directory of dirs) {
    const { parsed } = dotenv.config({
      quiet: true,
      path: path.resolve(directory, ".env")
    });
    if (parsed) env = { ...env, ...parsed };

    const configFile = path.resolve(directory, "tune.config.js");
    // The home tune.config.js is this file; don't recursively load itself.
    if (configFile === __filename || !fs.existsSync(configFile)) continue;

    const config = require(configFile);
    if (typeof config === "function") {
      ctx = (await config(ctx)) || ctx;
    } else if (Array.isArray(config)) {
      ctx.use(...config.flat(Infinity));
    } else {
      throw new Error(`Context file export is not a function or array: ${configFile}`);
    }
  }
  return ctx.use(
    man(),
    current(),
    basics(),
    tunefs({ paths: dirs, makeSchema: true }),
    models({
      default: "~openai/gpt-luna-latest",
      apiKeys: { openrouter: env.OPENROUTER_KEY }
    }),
    writer()
  )
}
