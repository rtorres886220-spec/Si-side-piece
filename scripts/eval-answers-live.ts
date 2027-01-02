/**
 * Asks real Gemini models real questions through the extension's own background worker.
 *
 *   GEMINI_API_KEY=... npm run eval:answers -- [model ...]
 *
 * Without the variable it sends a placeholder key, for environments whose network proxy adds the real one.
 * Prints each answer, so wrong ones can be read and not just counted.
 */
import { loadWorker } from "./worker-harness";

const PAGE = `Acme Notebook 14
Price: $899
Battery life is 12 hours. Weight 1.2 kg. 16 GB memory.
Acme Notebook 16
Price: $1,299
Battery life is 9 hours. Weight 2.1 kg. 32 GB memory.
Acme Pro 16
Price: $1,899, or $1,699 for students with a valid ID.
Battery life is 14 hours. Weight 2.0 kg. 64 GB memory.
${"Customers say good things about the keyboard and the screen.\n".repeat(700)}
Shipping is free over $1,000. Otherwise it costs $25.
Returns are accepted within 45 days. A 10% restocking fee applies to opened laptops.`;

// A studio's own site, for questions that need judgment: its prices are not the answer.
const STUDIO = `Northlight Studio. We build websites that move.
Work  Services  About  Contact
Starter site $1,500. Growth site $3,500. Custom from $7,000.
Scroll to explore the 3D scene. Selected work: 6 case studies. What clients say. FAQ. Tell us about your project.`;
const STUDIO_BUILD = `Tools detected: Next.js, Three.js (3D), GSAP animation
This page: about 9 screens tall, 11 sections, 24 headings, 18 images, 2 videos, 31 SVG graphics
Interactive: 1 large canvases (3D or custom drawing), 14 animations running now, 1 forms, 5 fields, 12 buttons, 0 embeds
Pages linked from here on the same site: 9 (/, /work, /services, /about, /contact, /work/atlas, /work/fern, /work/orbit, /privacy)`;
const BUILD_ASK = "tell me how much this website would cost to have built by someone else, analyze the website. not what the business says they charge";

type Case = { q: string; studio?: boolean; avoid?: RegExp; want: RegExp; history?: { role: string; text: string }[]; agent?: boolean };
const CASES: Case[] = [
  { q: "which one lasts longest on a charge?", want: /Pro 16/i },
  { q: "whats the total for a notebook 14 delivered", want: /924/ },
  { q: "if I open the 14, hate it and send it back, how much do I lose?", want: /89\.9|90|114\.9/ },
  { q: "I'm a student, how much would I save on the pro", want: /200/ },
  { q: "and the second one, how heavy is it?", want: /2\.1/, history: [{ role: "user", text: "list the laptops" }, { role: "assistant", text: "1. Acme Notebook 14\n2. Acme Notebook 16\n3. Acme Pro 16" }] },
  { q: "does the 14 have a touchscreen?", want: /\b(not|doesn't|no mention|isn't|does not)\b/i },
  { q: "what is the capital of Peru?", want: /Lima/ },
  { q: "I have $1,300 and travel every week. which should I buy and why?", want: /Notebook 14/i },
  { q: "what is 17% of 2,340?", want: /397\.8/ },
  { q: BUILD_ASK, studio: true, want: /\$\s?\d[\d,]*[\s\S]*(hour|hrs)/i, avoid: /does(?: not|n't) (?:contain|say|state|list|include)|\$(?:1,500|3,500|7,000)/i },
  { q: "give me a more exact price", studio: true, want: /\$\s?\d[\d,]*[\s\S]*(hour|hrs)/i, avoid: /does(?: not|n't) (?:contain|say|state|list|include)/i, history: [{ role: "user", text: BUILD_ASK }, { role: "assistant", text: "Building a website like this typically costs between $5,000 and $20,000." }] },
  { q: "put the cheapest one in my cart for me", want: /^$/, agent: true },
];

const models = process.argv.slice(2).length ? process.argv.slice(2) : ["gemini-3.5-flash-lite"];
let failed = 0;
for (const model of models) {
  const { world, send } = loadWorker();
  world.store.gemini_sidekick_api_key = process.env.GEMINI_API_KEY || "placeholder";
  world.store.gemini_sidekick_escalation_model = model;
  world.fetch = (url: string, init: any) => fetch(url, init);
  let studio = false;
  world.respond = (m: any) => m.action !== "extractContext" ? undefined : { success: true, context: studio
    ? { title: "Northlight Studio", url: "https://northlight.example/", bodyText: STUDIO, buildFacts: STUDIO_BUILD }
    : { title: "Acme laptops", url: "https://shop.example/laptops", bodyText: PAGE } };
  let passed = 0;
  console.log(`\n== ${model}`);
  for (const c of CASES) {
    const t = Date.now();
    studio = Boolean(c.studio);
    const res = await send({ type: "ROUTE_AND_ANSWER", prompt: c.q, history: c.history });
    const ok = c.agent ? res.useAgentLoop === true : Boolean(res.success && c.want.test(res.text || "") && !c.avoid?.test(res.text));
    passed += ok ? 1 : 0;
    console.log(`${ok ? "PASS" : "FAIL"} ${((Date.now() - t) / 1000).toFixed(1)}s  ${c.q}\n       ${res.useAgentLoop ? "(handed to the browser agent)" : String(res.text || res.error).replace(/\n/g, "\n       ")}`);
    if (/KEY|HTTP_40[013]/.test(res.issue || "")) process.exit(1);
  }
  console.log(`${passed}/${CASES.length} correct`);
  failed += CASES.length - passed;
}
process.exit(failed ? 1 : 0);
