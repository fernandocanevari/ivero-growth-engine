import type { ReactNode } from "react";

type Block =
  | { type: "paragraph"; lines: string[] }
  | { type: "heading"; text: string }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "divider" };

function isMarkerAt(text: string, index: number, marker: string): boolean {
  const character = marker[0];
  return text.startsWith(marker, index)
    && text[index - 1] !== character
    && text[index + marker.length] !== character;
}

function findClosingMarker(text: string, marker: string, start: number): number {
  let closing = text.indexOf(marker, start);
  while (closing !== -1) {
    if (isMarkerAt(text, closing, marker)) return closing;
    closing = text.indexOf(marker, closing + marker.length);
  }
  return -1;
}

function renderInline(text: string, prefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let plain = "";

  const flushPlain = () => {
    if (plain) nodes.push(plain);
    plain = "";
  };

  for (let index = 0; index < text.length;) {
    const rest = text.slice(index);
    const link = /^\[([^\]]*)\]\([^)]+\)/.exec(rest);
    if (link) {
      flushPlain();
      nodes.push(link[1]);
      index += link[0].length;
      continue;
    }

    const character = text[index];
    let marker: string | null = null;
    if (character === "*" || character === "_") {
      if (isMarkerAt(text, index, character.repeat(2))) marker = character.repeat(2);
      else if (isMarkerAt(text, index, character)) marker = character;
    }

    if (marker) {
      const contentStart = index + marker.length;
      const closing = findClosingMarker(text, marker, contentStart);
      if (closing > contentStart) {
        flushPlain();
        const content = text.slice(contentStart, closing);
        const key = `${prefix}-${index}`;
        nodes.push(marker.length === 2
          ? <strong key={key} className="font-medium text-foreground">{content}</strong>
          : <em key={key}>{content}</em>);
        index = closing + marker.length;
        continue;
      }
    }

    plain += text[index];
    index += 1;
  }

  flushPlain();
  return nodes;
}

function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: Extract<Block, { type: "list" }> | null = null;

  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ type: "paragraph", lines: paragraph });
    paragraph = [];
  };
  const flushList = () => {
    if (list) blocks.push(list);
    list = null;
  };
  const flushAll = () => {
    flushParagraph();
    flushList();
  };

  for (const rawLine of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = rawLine.trim();
    if (!line) {
      flushAll();
      continue;
    }
    if (/^(?:---|\*\*\*)$/.test(line)) {
      flushAll();
      blocks.push({ type: "divider" });
      continue;
    }

    const heading = /^#+\s+(.+)$/.exec(line);
    if (heading) {
      flushAll();
      blocks.push({ type: "heading", text: heading[1] });
      continue;
    }

    const bullet = /^[-*•]\s+(.+)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.+)$/.exec(line);
    if (bullet || numbered) {
      flushParagraph();
      const ordered = Boolean(numbered);
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { type: "list", ordered, items: [] };
      }
      list.items.push((bullet || numbered)![1]);
      continue;
    }

    flushList();
    paragraph.push(line);
  }

  flushAll();
  return blocks;
}

function renderParagraph(lines: string[]): ReactNode[] {
  const nodes: ReactNode[] = [];
  lines.forEach((line, index) => {
    if (index > 0) nodes.push(<br key={`break-${index}`} />);
    nodes.push(...renderInline(line, `line-${index}`));
  });
  return nodes;
}

export function SimuladorAnswerText({ text }: { text: string }) {
  if (!text.trim()) return null;
  const blocks = parseBlocks(text);

  return (
    <div className="space-y-2 leading-relaxed">
      {blocks.map((block, blockIndex) => {
        const key = `block-${blockIndex}`;
        if (block.type === "heading") {
          return <h3 key={key} className="text-[13px] font-medium text-foreground">{block.text}</h3>;
        }
        if (block.type === "divider") return <hr key={key} className="border-t border-border" />;
        if (block.type === "list") {
          const List = block.ordered ? "ol" : "ul";
          return (
            <List key={key} className={`${block.ordered ? "list-decimal" : "list-disc"} pl-5`}>
              {block.items.map((item, itemIndex) => (
                <li key={`item-${itemIndex}`}>{renderInline(item, `item-${blockIndex}-${itemIndex}`)}</li>
              ))}
            </List>
          );
        }
        return <p key={key}>{renderParagraph(block.lines)}</p>;
      })}
    </div>
  );
}
