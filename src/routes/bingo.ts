import { randomUUID } from "crypto";
import type { FastifyPluginCallback } from "fastify";
import { generateBingoPDF } from "../lib/generate-bingo-pdf";

type Bingo = {
  words: string[];
  cards: number;
  title: string;
  subtitle: string;
  footer?: string;
};

// Rotas relacionadas a Bingo
export const bingoRoutes: FastifyPluginCallback = (
  instance,
  _options,
  done
) => {
  instance.post("/pdf", async (request) => {
    const { cards, title, subtitle, footer, words } = request.body as Bingo;

    const result = await generateBingoPDF(words, {
      cards,
      title,
      subtitle,
      footer,
    });

    return { message: `Generated file ${result}` };
  });

  done();
};
