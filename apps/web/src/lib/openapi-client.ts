/** The part of the API page that runs in the browser; kept apart so the OpenAPI file stays on the server. */
export interface Param { name: string; text: string }

export const LANGUAGES = ["curl", "Python", "JavaScript"] as const;
export type Language = (typeof LANGUAGES)[number];
export function sample(lang: Language, url: string): string {
  if (lang === "curl") return `curl "${url}"`;
  if (lang === "Python") return `import requests\n\nr = requests.get("${url}", timeout=10)\nr.raise_for_status()\nprint(r.json()["data"])`;
  return `const r = await fetch("${url}");\nif (!r.ok) throw new Error(r.statusText);\nconst { data, meta } = await r.json();`;
}

/** Lines of a response shown on the page; the rest is one click away. */
export const PREVIEW_LINES = 60;
