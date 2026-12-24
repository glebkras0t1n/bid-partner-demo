// Reads project documents in the browser and picks what the partner needs from them.
// The files stay on this computer. Only the picked text goes into the call.

/** Nuance takes up to 24,000 characters of typed words at once. */
const LIMIT = 18000;
const CHUNK = 900;
const MAX_BYTES = 50 * 1024 * 1024;

// What to look for in a long document, one line per thing in the project brief.
const TOPICS = [
  /project (name|title|location|description)|square f(ee|oo)t|\bsq\.? ?ft|scope of (the )?work|new construction|renovation/gi,
  /bids? (are )?due|bid opening|bid date|pre-?bid|deadline|substantial completion|calendar days|addend(a|um)/gi,
  /\bowner\b|school district|public (works|project|agency)|private(ly)?|county of|city of/gi,
  /prevailing wage|davis-?bacon|certified payroll|wage (rate|determination)/gi,
  /\bstor(y|ies)\b|number of floors|building height|(two|three|four|five|single)-story/gi,
  /\bbond(s|ing|ed)?\b|surety/gi,
  /exclu(ded|sion|sions)|not in (the )?contract|special (requirement|condition|provision)s?|working hours|night work|noise|hazardous|asbestos|background check/gi,
  /bid package|electrical|hvac|mechanical|plumbing|roofing|structural steel|concrete|drywall|gypsum/gi,
];

/** Nuance refuses text in other scripts, so keep plain characters only. */
const plain = (text) =>
  text
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2010-\u2015]/g, "-").replace(/[\u2022\u25aa\u25cf]/g, "- ")
    .normalize("NFKD").replace(/[^\x20-\x7e\n]/g, " ")
    .replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{2,}/g, "\n").trim();

async function pdfPages(file) {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({ data: await file.arrayBuffer() });
  try {
    const pdf = await task.promise;
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const { items } = await (await pdf.getPage(n)).getTextContent();
      pages.push(items.map((item) => (item.str ?? "") + (item.hasEOL ? "\n" : "")).join(""));
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

async function wordPages(file) {
  const { default: mammoth } = await import("mammoth");
  return [(await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value];
}

/** Returns { name, pages: [text] }. Throws an error with a message fit for the screen. */
export async function readDocument(file) {
  const kind = file.name.toLowerCase().split(".").pop();
  const read = { pdf: pdfPages, docx: wordPages, txt: async (f) => [await f.text()], md: async (f) => [await f.text()] }[kind];
  if (!read) throw new Error(`${file.name}: use a PDF, Word (.docx) or text file.`);
  if (file.size > MAX_BYTES) throw new Error(`${file.name} is over 50 MB. Try a smaller file.`);
  let pages;
  try {
    pages = (await read(file)).map(plain);
  } catch (error) {
    console.error(error);
    throw new Error(
      error?.name === "PasswordException" ? `${file.name} is locked with a password.` : `${file.name} couldn't be opened.`,
    );
  }
  if (pages.join("").length < 40) throw new Error(`${file.name} has no readable text. It may be a scan.`);
  return { name: plain(file.name) || "document", pages };
}

function chunksOf({ name, pages }) {
  return pages.flatMap((text, i) => {
    const where = pages.length > 1 ? `${name}, page ${i + 1}` : name;
    const parts = [];
    for (let at = 0; at < text.length; at += CHUNK) parts.push({ where, text: text.slice(at, at + CHUNK) });
    return parts;
  });
}

/** The whole text if it fits, else the opening and the best passages for every topic. */
export function pickPassages(documents) {
  const chunks = documents.flatMap(chunksOf);
  const cost = (chunk) => chunk.text.length + chunk.where.length + 4;
  const whole = chunks.reduce((sum, chunk) => sum + cost(chunk), 0) <= LIMIT;
  const picked = new Set(whole ? chunks : []);
  if (!whole) {
    let left = LIMIT;
    const take = (chunk) => {
      if (!chunk || picked.has(chunk) || cost(chunk) > left) return;
      picked.add(chunk);
      left -= cost(chunk);
    };
    chunks.slice(0, 3).forEach(take);
    const ranked = TOPICS.map((topic) =>
      chunks
        .map((chunk) => [chunk, chunk.text.match(topic)?.length ?? 0])
        .filter(([, hits]) => hits)
        .sort((a, b) => b[1] - a[1])
        .map(([chunk]) => chunk),
    );
    for (let i = 0; i < 20; i++) ranked.forEach((list) => take(list[i]));
  }
  let last = "";
  const text = chunks
    .filter((chunk) => picked.has(chunk))
    .map((chunk) => {
      const head = chunk.where === last ? "" : `[${chunk.where}]\n`;
      last = chunk.where;
      return head + chunk.text;
    })
    .join("\n");
  return { text, whole };
}
