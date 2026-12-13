// Repeated headings stay separate: "Chorus", "Chorus (2)", ...
export function parseSections(text) {
    const sections = [];
    let cur = { name: 'Intro', lines: [] };
    const push = () => {
        if (!cur.lines.some((l) => l.trim() !== '')) return;
        sections.push({ name: cur.name, text: cur.lines.join('\n') });
    };
    (text || '').split('\n').forEach((line) => {
        const t = line.trim();
        if (t.startsWith('[') && t.endsWith(']') && t.length > 2) {
            push();
            cur = { name: t.slice(1, -1).trim() || 'Section', lines: [] };
        } else {
            cur.lines.push(line);
        }
    });
    push();

    const originalNames = new Set(sections.map((section) => section.name));
    const used = new Set();
    return sections.map((section) => {
        let key = section.name;
        if (used.has(key)) {
            let count = 2;
            do {
                key = `${section.name} (${count++})`;
            } while (originalNames.has(key) || used.has(key));
        }
        used.add(key);
        return { ...section, key };
    });
}
