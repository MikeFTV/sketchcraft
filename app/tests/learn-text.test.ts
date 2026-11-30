// Every Learn lesson shows its title, summary and steps from the language files: a lesson added with English only in
// learn.tsx showed raw keys ("learn.lesson.copies.title") in the Learn window (found by the 0.3.13 docs crawl).
import { describe, expect, it } from "vitest";
import { LESSONS } from "../src/learn";
import de from "../src/locale-de";
import en from "../src/locale-en";
import es from "../src/locale-es";
import fr from "../src/locale-fr";
import it_ from "../src/locale-it";
import ja from "../src/locale-ja";
import pt from "../src/locale-pt";
import zh from "../src/locale-zh";

const LANGS: Record<string, Record<string, string | null>> = { en, fr, de, es, it: it_, ja, pt, zh };

describe("Learn lessons are in every language", () => {
  for (const [lang, table] of Object.entries(LANGS)) {
    it(lang, () => {
      const missing: string[] = [];
      for (const l of LESSONS) {
        for (const k of [`learn.lesson.${l.id}.title`, `learn.lesson.${l.id}.about`]) if (!table[k]) missing.push(k);
        l.steps.forEach((s, i) => {
          if (!table[`learn.step.${l.id}.${i}.do`]) missing.push(`learn.step.${l.id}.${i}.do`);
          if (s.how && !table[`learn.step.${l.id}.${i}.how`]) missing.push(`learn.step.${l.id}.${i}.how`);
        });
      }
      expect(missing).toEqual([]);
    });
  }
});
