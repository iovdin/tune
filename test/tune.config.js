const tune = require("../dist/tune.js")
const fs = require("fs");
const path = require("path");

module.exports = async (ctx) => tune.makeContext(
  tune.envmd({ 
    mult: {
      name: "mult",
      type: "tool",
      schema: {
        "description": "Multiply 2 numbers",
        "parameters": {
          "type": "object",
          "properties": {
            "a": {
              "type": "number",
              "description": "first argument"
            },
            "b": {
              "type": "number",
              "description": "second argument"
            }
          },
          "required": ["a", "b"]
        },
      },
      exec: async ({a, b}) => {
        return a * b;
      }
    },
    echo: {
      type: "text",
      name: "echo",
      read: async () => fs.readFileSync(path.resolve(__dirname, "echo.prompt"), "utf8")
    },
    sun: {
      type: "image",
      name: "sun",
      read: async () => fs.readFileSync(path.resolve(__dirname, "sun.webp"))
    }
  }),
  async function model(name, args) {
    if (args.type !== 'any' && args.type !== 'llm') {
      return;
    }

    if (name === "default" && args.type === "llm") {
      name = "openai/gpt-6-luna";
    }


    const res = await fetch("https://openrouter.ai/api/v1/models", {
      method: "GET",
    });
    if (!res.ok) throw new Error(`Error: ${res.status} ${res.statusText}`);
    const content = await res.json();
    let models =  content.data;

    if (args.match === "regex") {
      // Default filter by exact match or regex
      let re;
      if (args.match === "regex") {
        re = new RegExp(name);
      }

      models = models.filter((item) => {
        if (args.match === "exact" && item.id === actualName) {
          return true;
        }
        if (re) {
          return re.test(item.id);
        }
        return false;
      });
    } else {
      models = models.filter(model => model.id === name)
    }

    if (!models.length) {
      return;
    }

    if (args.output === 'all') {
      return models.map(model => ({ 
        type: "llm", 
        source: "openrouter",
        name: model.id || model.name
      }));
    }

    const model = models[0];
    return {
      type: "llm",
      name: model.id || model.name,
      source: "openrouter",
      exec: async (payload) => {
        const { messages, ...rest } = payload;
        return {
          url: "https://openrouter.ai/api/v1/chat/completions",
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${process.env.OPENROUTER_KEY}`
          },
          body: JSON.stringify({
            model: model.id,
            messages: messages.filter((msg) => msg.role !== "comment"),
            ...rest,
          }),
        };
        return createExecFunction(model, payload, key, this);
      },
    };
  },
  async function readFile(filename, opts) {
    if (!fs.existsSync(filename)) {
      return
    }
    return {
      name: filename,
      type: "text",
      read: async (bin) => fs.readFileSync(filename, bin ? "binary" : "utf8")
    }
  },
  async function write(filename, content) {
    fs.writeFileSync(filename, content)
    return "saved"
  }
)

