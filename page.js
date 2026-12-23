import { BRIEF, PACKAGES, SUBS } from "./data.js";

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};
const packageName = (id) => PACKAGES.find((p) => p.id === id).name;

let conversation = null;
let muted = false;
let brief = {};
let excluded = new Set();
let listShown = false;
let outreachStarted = false;

// ---------- screen ----------
function drawPackages() {
  $("packages").replaceChildren(
    ...PACKAGES.map((p) => {
      const row = el("tr");
      row.append(el("td", p.name), el("td", p.bids || "None yet", p.bids ? "num" : "num none"), el("td", p.target, "num"));
      return row;
    }),
  );
}
function drawBrief() {
  $("brief").replaceChildren(
    ...BRIEF.map(([key, label]) => {
      const box = el("div", null, brief[key] ? "filled" : "");
      box.append(el("dt", label), el("dd", brief[key] ?? "To confirm"));
      return box;
    }),
  );
}
const included = () => SUBS.filter((s) => !excluded.has(s.name));
function drawList() {
  $("list").hidden = !listShown;
  $("subs").replaceChildren(
    ...SUBS.map((s) => {
      const row = el("tr", null, excluded.has(s.name) ? "off" : "");
      const box = el("input");
      box.type = "checkbox";
      box.checked = !excluded.has(s.name);
      box.disabled = outreachStarted;
      box.setAttribute("aria-label", `Invite ${s.name}`);
      box.onchange = () => {
        setIncluded(s.name, box.checked);
        tell(`The user ${box.checked ? "put back" : "took off"} ${s.name} on the list by hand.`);
      };
      const first = el("td");
      first.append(box);
      row.append(first, el("td", s.name), el("td", packageName(s.pkg)), el("td", s.why), el("td", `${s.rate}%`, "num"));
      return row;
    }),
  );
  $("count").textContent = outreachStarted
    ? `Outreach started for ${included().length} companies. Demo mode: no messages were sent.`
    : `${included().length} of ${SUBS.length} companies selected`;
  $("approve").hidden = outreachStarted;
  $("approve").disabled = included().length === 0;
}
function setIncluded(name, on) {
  if (on) excluded.delete(name);
  else excluded.add(name);
  drawList();
}

// ---------- what Mira can do ----------
function findCompany(text) {
  const wanted = String(text).toLowerCase().trim();
  if (!wanted) return null;
  const hits = SUBS.filter((s) => s.name.toLowerCase().includes(wanted) || wanted.includes(s.name.toLowerCase()));
  return hits.length === 1 ? hits[0] : null;
}
function runTool(name, args) {
  if (name === "update_project_brief") {
    if (!BRIEF.some(([key]) => key === args.field) || typeof args.value !== "string") {
      return { output: { error: { message: "Unknown brief field" } } };
    }
    brief[args.field] = args.value;
    drawBrief();
    return { output: { saved: args.field }, silent: true };
  }
  if (name === "prepare_subcontractor_list") {
    listShown = true;
    drawList();
    $("list").scrollIntoView({ behavior: "smooth", block: "start" });
    return {
      output: {
        on_screen: true,
        companies: included().length,
        packages: PACKAGES.length,
        worth_noticing: "Electrical has no bids yet and has the strongest match: Brightwell Electric, 4 past jobs, all on time.",
        list: included().map((s) => ({ company: s.name, package: packageName(s.pkg), why: s.why })),
      },
    };
  }
  if (name === "set_subcontractor_included") {
    const company = findCompany(args.company);
    if (!listShown || outreachStarted) return { output: { error: { message: "The list isn't open for changes" } } };
    if (!company || typeof args.included !== "boolean") {
      return { output: { error: { message: "No single company on the list matches that name" } } };
    }
    setIncluded(company.name, args.included);
    return { output: { company: company.name, included: args.included, companies_left: included().length } };
  }
  if (name === "start_outreach") {
    if (!listShown) return { output: { error: { message: "The user hasn't seen the list yet" } } };
    if (!included().length) return { output: { error: { message: "No companies are selected" } } };
    outreachStarted = true;
    drawList();
    return { output: { started: true, companies: included().length, next: "Replies and follow-ups will show up on the project page." } };
  }
  return { output: { error: { message: `Unknown tool ${name}` } } };
}

// ---------- call ----------
let line = null;
function say(who, text) {
  if (!line || line.who !== who) {
    const p = el("p");
    p.append(el("b", `${who}: `), document.createTextNode(""));
    $("log").append(p);
    line = { who, text: p.lastChild };
  }
  line.text.data += text;
  $("log").scrollTop = $("log").scrollHeight;
}
const status = (text) => { $("status").textContent = text; };
function tell(text) {
  if (conversation?.live) conversation.append("thinking", text).catch(console.error);
}
function reset() {
  brief = {}; excluded = new Set(); listShown = false; outreachStarted = false; line = null; muted = false;
  $("mute").textContent = "Mute";
  $("log").replaceChildren();
  $("video").hidden = true;
  drawBrief(); drawList();
}
function openCall() {
  reset();
  document.body.classList.add("in-call");
  $("call").hidden = false;
  $("brief-section").hidden = false;
  $("start").disabled = true;
}
function callOver(text) {
  $("video").hidden = true;
  status(text);
  $("start").disabled = false;
  $("start").textContent = "Call Mira again";
  if (conversation) conversation.live = false;
}

const OPENING =
  "Open the call now. Say hi, that you're their Bid Management Partner and you're here to help them get more bids from subcontractors. " +
  "Say you see the school project and have been through the basics, and you'd like to check a few details. Then ask whether it's a public project.";

async function start() {
  openCall();
  status("Mira is joining. This can take up to half a minute.");
  try {
    const { createNuanceConversation } = await import("@nuancelabs/js-sdk");
    const call = createNuanceConversation({
      mediaDevices: { cameraEnabled: false },
      token: async () => {
        const response = await fetch("/api/nuance-token", { method: "POST" });
        if (!response.ok) throw new Error(await response.text());
        return (await response.json()).token;
      },
    });
    conversation = call;
    call.onChange((event) => {
      if (event.type === "tracks-changed") {
        call.avatar.videoTrack?.attach($("video"));
        call.avatar.audioTrack?.attach($("audio"));
      }
      if (event.type === "avatar-presented") {
        call.live = true;
        $("video").hidden = false;
        status("");
        void call.sendInterfaceEvent({ type: "response.create", response: { instructions: OPENING } });
      }
      if (event.type === "media-failed") say("System", "Microphone is off. Allow it in the browser and call again. ");
      if (event.type === "session-ended") callOver("The call has ended.");
    });
    call.onInterfaceEvent((event) => {
      if (event.type === "session.output_transcript.delta") say("Mira", String(event.delta));
      if (event.type === "session.input_transcript.delta") say("You", String(event.delta));
    });
    call.onToolCall(async (toolCall) => {
      const { output, silent } = runTool(toolCall.name, toolCall.arguments ?? {});
      await call.sendToolResult(toolCall.callId, output, silent ? { reply: false } : undefined);
    });
    await call.connect();
  } catch (error) {
    console.error(error);
    callOver(
      error.name === "MediaAccessError" || /microphone/.test(error.message)
        ? "Mira needs your microphone. Allow it in the browser and call again."
        : error.message || "The call couldn't start. Try again.",
    );
  }
}

// ---------- preview without a call: open /?preview ----------
async function preview() {
  openCall();
  status("Preview without a live call");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const steps = [
    ["Mira", "Hi! I'm Mira, your Bid Management Partner. I see the school project, and I've been through the basics. Is it a public project?"],
    ["You", "Yes, it's a school district."], ["update_project_brief", { field: "ownership", value: "Public, school district" }],
    ["Mira", "Got it. Are there prevailing wage requirements?"],
    ["You", "Yes. Two stories, by the way."], ["update_project_brief", { field: "prevailing_wage", value: "Required" }], ["update_project_brief", { field: "stories", value: "2" }],
    ["Mira", "Thanks. What about bonding, and any exclusions?"],
    ["You", "Bonds on packages over 500K. No night work."], ["update_project_brief", { field: "bonding", value: "Packages over $500K" }], ["update_project_brief", { field: "exclusions", value: "No night work" }],
    ["Mira", "Anything on specific packages that would help more subs respond?"],
    ["You", "Electrical can phase the work over summer."], ["update_project_brief", { field: "package_notes", value: "Electrical: phased over summer" }],
    ["Mira", "Great, that's enough to start. I'll first put together the subs you've worked with, matched to each package. You review it, then we start outreach. How does that sound?"],
    ["You", "Sounds good."], ["prepare_subcontractor_list", {}],
    ["Mira", "Here are 15 companies across all seven packages. Take a look and tell me who to drop."],
  ];
  for (const [who, what] of steps) {
    if (typeof what === "string") { say(who, what); await wait(700); } else runTool(who, what);
  }
}

const inPreview = new URLSearchParams(location.search).has("preview");
$("start").onclick = inPreview ? preview : start;
$("hangup").onclick = () => {
  if (conversation) void conversation.disconnect();
  callOver("The call has ended.");
};
$("mute").onclick = async () => {
  if (!conversation?.live) return;
  await conversation.sendInterfaceEvent({ type: muted ? "session.input_audio.unmute" : "session.input_audio.mute" });
  muted = !muted;
  $("mute").textContent = muted ? "Unmute" : "Mute";
};
$("approve").onclick = () => {
  const { output } = runTool("start_outreach", {});
  if (output.started && conversation?.live) {
    void conversation.append("commentary", `The user approved the list with the button. Outreach has started for ${output.companies} companies.`);
  }
};
drawPackages(); drawBrief(); drawList();
