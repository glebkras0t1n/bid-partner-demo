import { BRIEF, PACKAGES, SUBS } from "./data.js";

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};
const packageName = (id) => PACKAGES.find((p) => p.id === id).name;

// The call in progress: { name, live, hangUp(), mute(on), tell(text), announce(text) }.
let current = null;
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

// ---------- what the partner can do ----------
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
  if (current?.live) Promise.resolve(current.tell(text)).catch(console.error);
}
const PARTNERS = { mira: { name: "Mira", connect: connectNuance }, cara: { name: "Cara", connect: connectAnam } };
const chosen = () => PARTNERS[document.querySelector("[name=partner]:checked").value];
let ready = { mira: true, cara: true };
function drawPartners(busy) {
  for (const input of document.querySelectorAll("[name=partner]")) {
    input.disabled = busy || !ready[input.value];
    input.parentElement.title = ready[input.value] ? "" : "Not connected yet";
  }
}
/** A fresh element for each call: the two SDKs set it up differently. */
function newVideo() {
  $("video")?.remove();
  const video = el("video");
  video.id = "video";
  video.autoplay = true;
  video.playsInline = true;
  $("stage").append(video);
  return video;
}
function reset() {
  brief = {}; excluded = new Set(); listShown = false; outreachStarted = false; line = null; muted = false;
  $("mute").textContent = "Mute";
  $("log").replaceChildren();
  $("video")?.remove();
  drawBrief(); drawList();
}
function openCall() {
  reset();
  document.body.classList.add("in-call");
  $("call").hidden = false;
  $("brief-section").hidden = false;
  $("start").disabled = true;
  $("who").textContent = chosen().name;
  drawPartners(true);
}
function callOver(text) {
  $("video")?.remove();
  status(text);
  $("start").disabled = false;
  $("start").textContent = "Call again";
  drawPartners(false);
  if (current) current.live = false;
  current = null;
}

async function getToken(id) {
  const response = await fetch(`/api/token/${id}`, { method: "POST" });
  if (!response.ok) throw new Error(await response.text());
  return (await response.json()).token;
}

const OPENING =
  "Open the call now. Say hi, that you're their Bid Management Partner and you're here to help them get more bids from subcontractors. " +
  "Say you see the school project and have been through the basics, and you'd like to check a few details. Then ask whether it's a public project.";

async function connectNuance(call) {
  const { createNuanceConversation } = await import("@nuancelabs/js-sdk");
  const video = newVideo();
  const nuance = createNuanceConversation({
    mediaDevices: { cameraEnabled: false },
    token: () => getToken("mira"),
  });
  call.hangUp = () => nuance.disconnect();
  call.mute = (on) => nuance.sendInterfaceEvent({ type: `session.input_audio.${on ? "mute" : "unmute"}` });
  call.tell = (text) => nuance.append("thinking", text);
  call.announce = (text) => nuance.append("commentary", text);
  nuance.onChange((event) => {
    if (event.type === "tracks-changed") {
      nuance.avatar.videoTrack?.attach(video);
      nuance.avatar.audioTrack?.attach($("audio"));
    }
    if (event.type === "avatar-presented") {
      call.started();
      void nuance.sendInterfaceEvent({ type: "response.create", response: { instructions: OPENING } });
    }
    if (event.type === "media-failed") say("System", "Microphone is off. Allow it in the browser and call again. ");
    if (event.type === "session-ended") call.ended();
  });
  nuance.onInterfaceEvent((event) => {
    if (event.type === "session.output_transcript.delta") say("Mira", String(event.delta));
    if (event.type === "session.input_transcript.delta") say("You", String(event.delta));
  });
  nuance.onToolCall(async (toolCall) => {
    const { output, silent } = runTool(toolCall.name, toolCall.arguments ?? {});
    await nuance.sendToolResult(toolCall.callId, output, silent ? { reply: false } : undefined);
  });
  await nuance.connect();
}

const TOOL_NAMES = ["update_project_brief", "prepare_subcontractor_list", "set_subcontractor_included", "start_outreach"];

async function connectAnam(call) {
  const { AnamEvent, createClient } = await import("@anam-ai/js-sdk");
  const token = await getToken("cara");
  if (current !== call) return; // Hung up while the token was on its way.
  newVideo();
  const anam = createClient(token);
  call.hangUp = () => anam.stopStreaming();
  call.mute = (on) => (on ? anam.muteInputAudio() : anam.unmuteInputAudio());
  call.tell = (text) => anam.addContext(text);
  call.announce = (text) => anam.sendUserMessage(text);
  anam.addListener(AnamEvent.VIDEO_PLAY_STARTED, () => call.started());
  anam.addListener(AnamEvent.MIC_PERMISSION_DENIED, () => {
    call.ended("Cara needs your microphone. Allow it in the browser and call again.");
    void anam.stopStreaming();
  });
  anam.addListener(AnamEvent.CONNECTION_CLOSED, (reason, details) => {
    console.info("Anam closed the call:", reason, details);
    call.ended();
  });
  anam.addListener(AnamEvent.MESSAGE_STREAM_EVENT_RECEIVED, (event) => {
    say(event.role === "user" ? "You" : "Cara", event.content);
  });
  for (const name of TOOL_NAMES) {
    anam.registerToolCallHandler(name, {
      onStart: async (toolCall) => {
        const { output } = runTool(name, toolCall.arguments ?? {});
        if (output.error) throw new Error(output.error.message);
        return JSON.stringify(output);
      },
    });
  }
  await anam.streamToVideoElement("video");
}

async function start() {
  const partner = chosen();
  openCall();
  status(`${partner.name} is joining. This can take up to half a minute.`);
  const call = { live: false };
  call.started = () => {
    if (current !== call) return;
    call.live = true;
    $("video").classList.add("live");
    status("");
  };
  call.ended = (text = "The call has ended.") => {
    if (current === call) callOver(text);
  };
  current = call;
  try {
    await partner.connect(call);
  } catch (error) {
    console.error(error);
    call.ended(
      error.name === "MediaAccessError" || /microphone|permission/i.test(error.message)
        ? `${partner.name} needs your microphone. Allow it in the browser and call again.`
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
    ["Mira", `Hi! I'm ${chosen().name}, your Bid Management Partner. I see the school project, and I've been through the basics. Is it a public project?`],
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
    if (typeof what === "string") { say(who === "Mira" ? chosen().name : who, what); await wait(700); } else runTool(who, what);
  }
}

const inPreview = new URLSearchParams(location.search).has("preview");
$("start").onclick = inPreview ? preview : start;
$("hangup").onclick = () => {
  const call = current;
  callOver("The call has ended.");
  if (call?.hangUp) Promise.resolve(call.hangUp()).catch(console.error);
};
$("mute").onclick = async () => {
  if (!current?.live) return;
  await current.mute(!muted);
  muted = !muted;
  $("mute").textContent = muted ? "Unmute" : "Mute";
};
$("approve").onclick = () => {
  const { output } = runTool("start_outreach", {});
  if (output.started && current?.live) {
    void current.announce(`The list is approved with the button on screen. Outreach has started for ${output.companies} companies.`);
  }
};
drawPackages(); drawBrief(); drawList();
fetch("/api/partners")
  .then((response) => response.json())
  .then((state) => {
    ready = state;
    if (!ready.mira && ready.cara) document.querySelector("[value=cara]").checked = true;
    drawPartners($("start").disabled);
  })
  .catch(console.error);
