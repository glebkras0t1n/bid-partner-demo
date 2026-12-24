import { BRIEF, PACKAGES, SUBS } from "./data.js";
import { pickPassages, readDocument } from "./docs.js";

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};
const packageName = (id) => PACKAGES.find((p) => p.id === id).name;

// The call in progress: { live, hangUp(), mute(on), tell(text), announce(text) }.
// announce() is a turn the partner answers aloud; tell() is quiet context.
let current = null;
let muted = false;
// Each filled field: { value, found } where found means it came from a document and isn't confirmed yet.
let brief = {};
let waitingDocuments = null;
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
      const entry = brief[key];
      const box = el("div", null, entry ? `filled${entry.found ? " found" : ""}` : "");
      const value = el("dd", entry?.value ?? "To confirm");
      if (entry?.found) value.append(el("small", "From the documents, to confirm"));
      box.append(el("dt", label), value);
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
const openFields = () => BRIEF.filter(([key]) => !brief[key]).map(([, label]) => label);
/** Tells the partner what is left, so nobody is asked the same thing twice. */
function briefState() {
  const open = openFields();
  return open.length
    ? `The project brief is settled except for: ${open.join("; ")}. Ask only about those, one at a time, and don't ask about anything else again.`
    : "Everything in the project brief is settled or noted as open. Ask no more questions about it. Move on to the plan.";
}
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
    // "Open question" never wipes out something already known.
    if (/open question/i.test(args.value) && brief[args.field]) {
      return { output: { kept: brief[args.field].value }, silent: true };
    }
    brief[args.field] = { value: args.value, found: false };
    drawBrief();
    return { output: { saved: args.field }, silent: true };
  }
  if (name === "save_document_findings") {
    const saved = BRIEF.map(([key]) => key).filter((key) => typeof args[key] === "string" && args[key].trim());
    for (const key of saved) brief[key] = { value: args[key].trim(), found: true };
    drawBrief();
    return { output: { saved, still_open: openFields() } };
  }
  if (name === "confirm_document_findings") {
    for (const entry of Object.values(brief)) entry.found = false;
    drawBrief();
    return { output: { confirmed: true }, silent: true };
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
    return { output: { started: true, companies: included().length, status: "Started just now. Nobody has replied yet.", next: "Replies and follow-ups will show up on the project page." } };
  }
  return { output: { error: { message: `Unknown tool ${name}` } } };
}

// ---------- project documents ----------
function documentsStatus(text, bad = false) {
  $("docs-status").textContent = text;
  $("docs-status").classList.toggle("bad", bad);
}
function deliverDocuments() {
  if (!waitingDocuments || !current?.live) return;
  const message = waitingDocuments;
  waitingDocuments = null;
  Promise.resolve(current.announce(message)).catch((error) => {
    console.error(error);
    documentsStatus("The documents didn't reach your partner. Try again.", true);
  });
}
async function shareDocuments(files) {
  if (!files.length) return;
  if (!current) return documentsStatus("Call your partner first, then share the documents.", true);
  const call = current;
  documentsStatus(`Reading ${files.length === 1 ? files[0].name : `${files.length} files`}...`);
  const results = await Promise.allSettled([...files].map(readDocument));
  if (current !== call) return; // Hung up, or a new call started, while reading.
  const documents = results.filter((r) => r.status === "fulfilled").map((r) => r.value);
  const problems = results.filter((r) => r.status === "rejected").map((r) => r.reason.message);
  if (documents.length) {
    const { text, whole } = pickPassages(documents);
    const names = documents.map((d) => `${d.name} (${d.pages.length} ${d.pages.length === 1 ? "page" : "pages"})`).join(", ");
    waitingDocuments =
      `I just shared the project documents: ${names}. ` +
      (whole ? "Here is the full text.\n" : "They are long, so here are the passages that matter most. If something isn't in them, say you didn't find it, not that it isn't there.\n") +
      `=== DOCUMENTS ===\n${text}\n=== END OF DOCUMENTS ===\nSave what they settle, then tell me what you were able to learn about the project.`;
    say("You", `Shared ${names}. `);
    line = null;
    deliverDocuments();
    documentsStatus([`Shared: ${names}.`, ...problems].join(" "), problems.length > 0);
  } else documentsStatus(problems.join(" "), true);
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
  brief = {}; waitingDocuments = null; excluded = new Set(); listShown = false; outreachStarted = false; line = null; muted = false;
  $("mute").textContent = "Mute";
  $("log").replaceChildren();
  $("video")?.remove();
  documentsStatus("");
  drawBrief(); drawList();
}
function openCall() {
  reset();
  document.body.classList.add("in-call");
  $("call").hidden = false;
  $("docs").hidden = false;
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
  "Open the call now. Say hi, that you're their Bid Management Partner and you're here to help them get more bids on the school project. " +
  "Then offer to go through the project documents first: they can drop them on the screen, or you can just talk it through.";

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
  call.announce = async (text) => {
    await nuance.sendInterfaceEvent({ type: "response.item.create", item: { type: "message", role: "user", content: text } });
    await nuance.sendInterfaceEvent({ type: "response.create" });
  };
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
    if (BRIEF_TOOLS.includes(toolCall.name)) await call.tell(briefState());
    await nuance.sendToolResult(toolCall.callId, output, silent ? { reply: false } : undefined);
  });
  await nuance.connect();
}

const BRIEF_TOOLS = ["save_document_findings", "confirm_document_findings", "update_project_brief"];
const TOOL_NAMES = [...BRIEF_TOOLS, "prepare_subcontractor_list", "set_subcontractor_included", "start_outreach"];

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
  let lastMessage = null;
  anam.addListener(AnamEvent.MESSAGE_STREAM_EVENT_RECEIVED, (event) => {
    if (event.id !== lastMessage) line = null; // Each message gets its own line.
    lastMessage = event.id;
    say(event.role === "user" ? "You" : "Cara", event.content);
  });
  for (const name of TOOL_NAMES) {
    anam.registerToolCallHandler(name, {
      onStart: async (toolCall) => {
        const { output } = runTool(name, toolCall.arguments ?? {});
        if (output.error) throw new Error(output.error.message);
        if (BRIEF_TOOLS.includes(name)) call.tell(briefState());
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
    deliverDocuments();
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
    ["Mira", `Hi! I'm ${chosen().name}, your Bid Management Partner. If you have the project documents, drop them on the screen and I'll go through them first. Or we can just talk it through.`],
    ["You", "Shared sample-project-manual.pdf (5 pages)."],
    ["save_document_findings", { project: "Lincoln Elementary, Sacramento, 84,000 sq ft (p. 1)", schedule: "Bids due January 22, 2027 (p. 2)", ownership: "Public, school district (p. 1)", prevailing_wage: "Required, certified payroll weekly (p. 3)", stories: "2 (p. 1)", exclusions: "No night work, badged crews (p. 4)" }],
    ["Mira", "Here's what I was able to learn about your project. It's a public, two-story school with prevailing wage. Bids are due January 22, and crews need badges. Does that all sound right?"],
    ["You", "Yes, that's right."], ["confirm_document_findings", {}],
    ["Mira", "Great. One thing I couldn't find is bonding. Are bonds required?"],
    ["You", "Yes, on packages over 500K."], ["update_project_brief", { field: "bonding", value: "Packages over $500K" }],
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
$("choose").onclick = () => $("files").click();
$("files").onchange = () => {
  const files = [...$("files").files];
  $("files").value = "";
  void shareDocuments(files);
};
$("sample").onclick = async () => {
  try {
    const response = await fetch("/sample-project-manual.pdf");
    if (!response.ok) throw new Error(`Sample manual: ${response.status}`);
    await shareDocuments([new File([await response.blob()], "sample-project-manual.pdf")]);
  } catch (error) {
    console.error(error);
    documentsStatus("The sample manual didn't load. Try again.", true);
  }
};
// Take drops anywhere on the page: a miss would otherwise open the file and end the call.
addEventListener("dragover", (event) => {
  event.preventDefault();
  $("drop").classList.add("over");
});
addEventListener("dragleave", (event) => {
  if (!event.relatedTarget) $("drop").classList.remove("over");
});
addEventListener("drop", (event) => {
  event.preventDefault();
  $("drop").classList.remove("over");
  if (!$("docs").hidden) void shareDocuments([...event.dataTransfer.files]);
});
drawPackages(); drawBrief(); drawList();
fetch("/api/partners")
  .then((response) => response.json())
  .then((state) => {
    ready = state;
    if (!ready.mira && ready.cara) document.querySelector("[value=cara]").checked = true;
    drawPartners($("start").disabled);
  })
  .catch(console.error);
