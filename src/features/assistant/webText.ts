// `fetch_url`: a public web page as readable text, without driving the browser.

const BLOCKED_HOSTS = /^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i;

/**
 * Only public http(s) pages: no localhost, `.local` names or private, loopback and link-local IP
 * literals, so a page the agent reads cannot steer it into the user's own network. (A public name
 * that resolves to a private address is not caught here.)
 */
export function checkPublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    throw new Error(`not a valid URL: ${raw}`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("only http and https pages can be fetched");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (BLOCKED_HOSTS.test(host) || isPrivateAddress(host)) {
    throw new Error("local and private network addresses cannot be fetched");
  }
  return url;
}

function isPrivateAddress(host: string): boolean {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return (
      a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
    );
  }
  if (host.includes(":")) {
    const h = host.toLowerCase();
    return h === "::" || h === "::1" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80") || h.startsWith("::ffff:");
  }
  return false;
}

const BLOCK_TAGS = new Set([
  "P", "DIV", "LI", "TR", "H1", "H2", "H3", "H4", "H5", "H6", "ARTICLE", "SECTION", "HEADER",
  "FOOTER", "BR", "TABLE", "UL", "OL", "PRE", "BLOCKQUOTE", "DT", "DD", "NAV", "ASIDE", "MAIN",
]);
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "TEMPLATE", "IFRAME", "HEAD"]);

/** Readable text of an HTML document: one line per block, scripts and styles dropped. */
export function htmlToText(html: string): { title: string; text: string } {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const lines: string[] = [];
  let current = "";
  const flush = () => {
    const line = current.replace(/\s+/g, " ").trim();
    if (line) lines.push(line);
    current = "";
  };
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      current += node.textContent ?? "";
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (SKIP_TAGS.has(el.tagName)) return;
    const block = BLOCK_TAGS.has(el.tagName);
    if (block) flush();
    for (const child of Array.from(el.childNodes)) walk(child);
    if (block) flush();
    else current += " ";
  };
  if (doc.body) walk(doc.body);
  flush();
  // Collapse runs of identical lines (repeated nav and button labels).
  const text = lines.filter((line, i) => line !== lines[i - 1]).join("\n");
  return { title: doc.title.trim(), text };
}
