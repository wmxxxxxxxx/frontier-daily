import * as cheerio from "cheerio";
import { fetchWithTimeout } from "@/lib/utils";

export interface StructuredArxivFulltext {
  excerpt: string;
  sectionTitles: string[];
  tableCount: number;
  totalChars: number;
  htmlUrl: string;
}

type SectionCategory = "intro" | "method" | "experiment" | "conclusion" | "other" | "skip";

function classifySection(heading: string): SectionCategory {
  const h = heading.toLowerCase();
  if (
    /(related work|prior work|literature review|background and related|acknowledg|references|bibliography|appendix|supplementary|ethics|broader impact|reproducib|checklist|author contribution|funding|statement)/.test(
      h
    )
  ) {
    return "skip";
  }
  if (/(\bintroduction\b|\boverview\b|\bmotivation\b)/.test(h)) return "intro";
  if (/(\bconclusion\b|\blimitation|\bfuture work\b|\bdiscussion\b)/.test(h)) {
    return "conclusion";
  }
  if (
    /(\bexperiment|\bevaluation|\bresult|\bablation|\bbenchmark|\banalysis\b|\bcomparison|\bempirical)/.test(
      h
    )
  ) {
    return "experiment";
  }
  if (
    /(\bmethod|\bapproach|\bframework|\barchitecture|\balgorithm|\bdesign|\bmodel|\bsystem|\btraining|\bformulation|\bsynthesis|\bpipeline|\benvironment|\bimplementation|\bpreliminar)/.test(
      h
    )
  ) {
    return "method";
  }
  return "other";
}

function cleanText(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

function extractCompactTables($: cheerio.CheerioAPI): {
  blocks: string[];
  count: number;
} {
  const blocks: string[] = [];
  let totalLen = 0;

  $("figure.ltx_table").each((_, el) => {
    if (blocks.length >= 3 || totalLen >= 3400) return;
    const tbl = $(el).find("table.ltx_tabular, table").first();
    if (!tbl.length) return;
    const caption = cleanText($(el).find("figcaption").first().text());
    const rows: string[] = [];
    tbl.find("tr").each((rowIdx, tr) => {
      if (rowIdx >= 12) return;
      const cells: string[] = [];
      $(tr)
        .find("th, td")
        .each((_, cell) => {
          const val = cleanText($(cell).text());
          cells.push(val);
        });
      const joined = cells.filter(Boolean).join(" | ");
      if (joined) rows.push(joined.slice(0, 220));
    });
    if (rows.length < 2) return;
    const block = `${caption ? `Table: ${caption.slice(0, 220)}\n` : ""}${rows.join("\n")}`.slice(
      0,
      1400
    );
    blocks.push(block);
    totalLen += block.length;
  });

  return { blocks, count: blocks.length };
}

function parseArxivHtml(html: string, htmlUrl: string): StructuredArxivFulltext | null {
  const $ = cheerio.load(html);

  // Preserve LaTeX equations cleanly via alttext before removing math/noise nodes
  $("math[alttext]").each((_, el) => {
    const alt = ($(el).attr("alttext") || "").trim();
    if (alt && alt.length <= 160) {
      $(el).replaceWith(` $${alt}$ `);
    }
  });

  // Extract experiment tables BEFORE removing heavy markup
  const tables = extractCompactTables($);

  $(
    "script, style, nav, header, footer, svg, .ltx_bibliography, .ltx_role_refnum, .ltx_page_footer, .ltx_page_header, .ltx_dates, .ltx_note_outer, .ltx_authors, figure.ltx_figure, .ltx_appendix"
  ).remove();

  const sections: Array<{ heading: string; text: string; category: SectionCategory }> = [];

  const sectionEls = $("section.ltx_section");
  if (sectionEls.length > 0) {
    sectionEls.each((_, el) => {
      const heading = cleanText($(el).find("> h2.ltx_title_section, > .ltx_title").first().text());
      if (!heading) return;
      const category = classifySection(heading);
      if (category === "skip") return;
      const clone = $(el).clone();
      clone.find("> h2.ltx_title_section, > .ltx_title, figure.ltx_table").remove();
      const bodyText = cleanText(clone.text());
      if (bodyText.length < 120) return;
      sections.push({ heading, text: bodyText, category });
    });
  } else {
    // Fallback: split by h2/h3
    const body = $("article, main, body").first();
    const fallbackText = cleanText(body.text());
    if (fallbackText.length < 800) return null;
    sections.push({ heading: "Main Content", text: fallbackText, category: "method" });
  }

  if (sections.length === 0) return null;

  const budgets: Record<Exclude<SectionCategory, "skip">, number> = {
    intro: 3500,
    method: 10500,
    experiment: 8500,
    conclusion: 2000,
    other: 2200,
  };
  const used: Record<Exclude<SectionCategory, "skip">, number> = {
    intro: 0,
    method: 0,
    experiment: 0,
    conclusion: 0,
    other: 0,
  };

  const parts: string[] = [];
  const sectionTitles: string[] = [];

  // Prioritize intro -> method -> experiment -> conclusion -> other
  const order: Array<Exclude<SectionCategory, "skip">> = [
    "intro",
    "method",
    "experiment",
    "conclusion",
    "other",
  ];

  for (const cat of order) {
    const group = sections.filter((s) => s.category === cat);
    for (const s of group) {
      const remaining = budgets[cat] - used[cat];
      if (remaining < 200) continue;
      const slice =
        s.text.length > remaining ? `${s.text.slice(0, remaining)} ...` : s.text;
      parts.push(`#### ${s.heading}\n${slice}`);
      sectionTitles.push(s.heading);
      used[cat] += slice.length;
    }
  }

  if (tables.blocks.length > 0) {
    parts.push(`#### Extracted Result Tables\n${tables.blocks.join("\n\n")}`);
  }

  const excerpt = parts.join("\n\n").slice(0, 26500);
  if (excerpt.length < 800) return null;

  return {
    excerpt,
    sectionTitles,
    tableCount: tables.count,
    totalChars: excerpt.length,
    htmlUrl,
  };
}

export async function fetchArxivFulltextStructured(
  arxivId: string
): Promise<StructuredArxivFulltext | null> {
  const cleanId = arxivId.trim();
  if (!cleanId) return null;
  const candidates = [
    `https://arxiv.org/html/${cleanId}`,
    `https://arxiv.org/html/${cleanId}v1`,
  ];

  for (const url of candidates) {
    try {
      const res = await fetchWithTimeout(url, { timeoutMs: 20000 });
      if (!res.ok) continue;
      const html = await res.text();
      if (!html || html.length < 1500) continue;
      const parsed = parseArxivHtml(html, url);
      if (parsed) return parsed;
    } catch {
      // try next candidate
    }
  }
  return null;
}
