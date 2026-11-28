module.exports = async function defaultAppModel(name, args) {
    if (name !== "default" || args?.type !== "llm") {
      return
    }
    return {
      name: "default",
      type: "llm",
      source: "[default]",
      exec: async (payload, ctx) => ({
        url: "https://tune.ac/v1/chat/completions",
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify(payload),
      })
    };
  },
