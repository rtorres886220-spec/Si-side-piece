const { runCommands } = require("../lib/ui.cjs");
runCommands("tier1", [
  { cmd: "hello", page: "/" },
  { cmd: "/summarize", page: "/article" },
  { cmd: "/summarize tldr" },
  { cmd: "/summarize deep" },
  { cmd: "/cite the cost of the spade", page: "/" },
  { cmd: "/explain shipping" },
  { cmd: "/actions" },
  { cmd: "/copy" },
  { cmd: "/copy last" },
  { cmd: "/copy all" },
  { cmd: "/copy md" },
  { cmd: "/copy json" },
  { cmd: "/copy csv" },
  { cmd: "/help" },
  { cmd: "/notacommand" },
  { cmd: "/clear" }
]).catch((e) => { console.error(e); process.exit(1); });
