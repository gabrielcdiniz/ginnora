import { PDFDocument, rgb, StandardFonts, type PDFPage } from "pdf-lib";
import fs from "node:fs/promises";

/**
 * Gera um PDF com cartelas de Bingo de palavras (5x5, centro "livre").
 * - words: lista de palavras candidatas (mínimo 24 únicas).
 * - cards: quantas cartelas gerar (cada uma embaralhada).
 * - outputPath: caminho do PDF de saída.
 * - freeLabel: texto da casa central (default: "LIVRE").
 */

type Options = {
  cards?: number; // total de cartelas
  outputPath?: string; // arquivo de saída
  freeLabel?: string; // texto da casa central
  title?: string; // título de cada cartela
  subtitle?: string; // subtítulo de cada cartela
  footer?: string; // texto de rodapé em cada cartela
  page?: "A4" | "LETTER"; // tamanho da folha
  margin?: number; // margem externa da página (pt)
  gutter?: number; // espaço entre cartelas (pt)
};

export async function generateBingoPDF(
  words: string[],
  {
    cards = 4,
    outputPath = "bingo-4pp.pdf",
    freeLabel = "LIVRE",
    title = "Bingo de Palavras",
    subtitle = "",
    footer = "",
    page = "A4",
    margin = 36, // ~0.5"
    gutter = 18, // ~0.25"
  }: Options = {}
) {
  // Sanitiza e valida palavras únicas
  const pool = Array.from(
    new Set(words.map((w) => String(w).trim()).filter(Boolean))
  );
  if (pool.length < 16) {
    throw new Error(
      `Forneça ao menos 16 palavras únicas (recebi ${pool.length}).`
    );
  }

  // Medidas de página (pt)
  const pageSize =
    page === "LETTER"
      ? { W: 612, H: 792 } // Carta (8.5x11")
      : { W: 595.28, H: 841.89 }; // A4

  // Utilitários
  const shuffle = <T>(arr: T[]) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const sample16 = (arr: string[]) => shuffle(arr).slice(0, 16);

  // Cria PDF
  const pdf = await PDFDocument.create();
  const fontRegular = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);

  // Desenha UMA cartela (inclui título + grade 4x4) em um "slot" quadrado
  const drawCard = (opts: {
    page: any;
    x: number; // canto inferior-esquerdo do slot
    y: number;
    size: number; // lado do slot (cartela inteira)
    index: number; // número da cartela (1-based)
    words16: string[]; // 16 palavras
  }) => {
    const p = opts.page;
    const { x, y, size, index, words16 } = opts;

    // Layout interno da cartela (título + grade)
    const headerH = Math.max(32, size * 0.2); // altura da faixa de título
    const gridSize = size - headerH;
    const gridX = x;
    const gridY = y;
    const cell = gridSize / 4;

    // Título (linha 1) e subtítulo (linha 2)
    p.drawText(title, {
      x: x,
      y: y + gridSize + headerH - Math.min(24, headerH * 0.4) + 40,
      size: Math.min(32, headerH * 0.4),
      font: fontBold,
    });
    p.drawText(subtitle, {
      x: x,
      y: y + gridSize + headerH - Math.min(24, headerH * 0.5) + 16,
      size: Math.min(16, headerH * 0.45),
      font: fontBold,
    });
    p.drawText(`Cartela ${index}`, {
      x: x,
      y: y + gridSize + 8,
      size: Math.min(12, headerH * 0.4),
      font: fontRegular,
      color: rgb(0.3, 0.3, 0.3),
    });

    if (footer) {
      p.drawText(footer, {
        x: x,
        y: y - 14,
        size: Math.min(10, headerH * 0.3),
        font: fontRegular,
        color: rgb(0.3, 0.3, 0.3),
      });
    }

    // Moldura externa da grade
    p.drawRectangle({
      x: gridX,
      y: gridY,
      width: gridSize,
      height: gridSize,
      borderWidth: 1.2,
      color: rgb(1, 1, 1),
      borderColor: rgb(0, 0, 0),
    });

    // Linhas da grade
    for (let i = 1; i < 4; i++) {
      p.drawLine({
        start: { x: gridX + i * cell, y: gridY },
        end: { x: gridX + i * cell, y: gridY + gridSize },
        thickness: 1,
      });
      p.drawLine({
        start: { x: gridX, y: gridY + i * cell },
        end: { x: gridX + gridSize, y: gridY + i * cell },
        thickness: 1,
      });
    }

    // Monta as 16 células (centro é livre)
    const gridWords: string[] = new Array(16);
    let k = 0;
    for (let i = 0; i < 16; i++) {
      gridWords[i] = words16[k++];
    }

    // Função de escrita que se ajusta à largura da célula
    const pad = Math.max(4, cell * 0.005);
    const fitAndDraw = (text: string, cx: number, cy: number, bold = false) => {
      const maxW = cell - pad * 2;
      let sizeTxt = Math.min(6, cell * 0.2);
      const minSize = Math.max(4, cell * 0.1);
      const font = bold ? fontBold : fontRegular;

      while (
        sizeTxt > minSize &&
        font.widthOfTextAtSize(text, sizeTxt) > maxW
      ) {
        sizeTxt -= 0.5;
      }

      const textW = font.widthOfTextAtSize(text, sizeTxt);
      const textH = font.heightAtSize(sizeTxt);
      const tx = cx + (cell - textW) / 2;
      const ty = cy - 54 + (cell - textH) / 2 + textH * 0.15;

      const words = text.split(" ");
      if (words.length > 1 && textW > maxW) {
        // tenta quebrar em duas linhas
        const mid = (words.length / 2) | 0;
        const line1 = words.slice(0, mid).join(" ");
        const line2 = words.slice(mid).join(" ");
        const w1 = font.widthOfTextAtSize(line1, sizeTxt);
        const w2 = font.widthOfTextAtSize(line2, sizeTxt);
        if (w1 <= maxW && w2 <= maxW) {
          const tx1 = cx + (cell - w1) / 2;
          const tx2 = cx + (cell - w2) / 2;
          const ty1 = cy - 54 + (cell - textH * 2) / 2 + textH * 0.15 + textH;
          const ty2 = ty1 - textH;

          p.drawText(line1, {
            x: tx1,
            y: ty1,
            size: sizeTxt,
            font,
            color: rgb(0, 0, 0),
          });
          p.drawText(line2, {
            x: tx2,
            y: ty2 - 4,
            size: sizeTxt,
            font,
            color: rgb(0, 0, 0),
          });
          return;
        }
      }

      p.drawText(text, {
        x: tx,
        y: ty,
        size: sizeTxt,
        font,
        color: rgb(0, 0, 0),
      });
    };

    // Escreve célula a célula (origem em baixo-esquerda)
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const i = r * 4 + c;
        const cx = gridX + c * cell;
        const cy = gridY + (4 - r) * cell;

        fitAndDraw(gridWords[i], cx, cy, false);
      }
    }
  };

  // Layout 2×2 por página
  const innerW = pageSize.W - margin * 2;
  const innerH = pageSize.H - margin * 2;
  const slotW = (innerW - gutter) / 2 + 24; // duas colunas
  const slotH = (innerH - gutter) / 2; // duas linhas
  const slotSize = Math.min(slotW, slotH); // cartela quadrada dentro do slot

  // Coordenadas dos 4 slots (2x2). Vamos centralizar a cartela em cada slot.
  const slotCoords = (pageRef: PDFPage) => {
    const coords: { x: number; y: number }[] = [];
    for (let row = 1; row >= 0; row--) {
      // topo (row=1) depois baixo (row=0)
      for (let col = 0; col < 2; col++) {
        const sx = margin + col * (slotW + gutter) + (slotW - slotSize) / 2;
        const sy = margin + row * (slotH + gutter) + (slotH - slotSize) / 2;
        coords.push({ x: sx, y: sy });
      }
    }
    return coords;
  };

  let cardIndex = 0;
  while (cardIndex < cards) {
    const pageRef = pdf.addPage([pageSize.W, pageSize.H]);
    const positions = slotCoords(pageRef);

    // desenhar bordas dos slots - dashed
    pageRef.drawLine({
      start: {
        x: 0,
        y: pageSize.H / 2,
      },
      end: {
        x: pageSize.W,
        y: pageSize.H / 2,
      },
      thickness: 1,
      dashArray: [3, 3],
      color: rgb(0.7, 0.7, 0.7),
    });
    pageRef.drawLine({
      start: {
        x: pageSize.W / 2,
        y: 0,
      },
      end: {
        x: pageSize.W / 2,
        y: pageSize.H,
      },
      thickness: 1,
      dashArray: [3, 3],
      color: rgb(0.7, 0.7, 0.7),
    });

    for (let pos = 0; pos < 4 && cardIndex < cards; pos++) {
      const words16 = sample16(pool);

      drawCard({
        page: pageRef,
        x: positions[pos].x + 2,
        y: positions[pos].y,
        size: slotSize,
        index: cardIndex + 1,
        words16,
      });

      cardIndex++;
    }
  }

  // Salva
  const bytes = await pdf.save();
  await fs.writeFile(outputPath, bytes);
  return outputPath;
}
