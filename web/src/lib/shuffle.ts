// Animação de embaralhar a galeria, desenhada num canvas (um laço só de requestAnimationFrame,
// na taxa da tela: 120 quadros por segundo no iPhone e nos Macs com ProMotion).
// Como um embaralhar de mesa (riffle): as fotos viram cartas (verso vermelho com o símbolo de plástico),
// formam dois montes frente a frente, o monte inteiro entorta a ponta, as cartas de baixo soltam primeiro
// e caem intercaladas, as metades viram um maço só e as cartas voltam para a grade na nova ordem.
// No "estou com sorte", a carta do meio do maço é puxada para fora e revelada.
// Feita e ajustada na bancada (artefato), sem os controles.

// hidden: a foto não estava na tela (depois do "estou com sorte"): começa escondida atrás da carta à mostra
export type Card = { img: HTMLImageElement | HTMLCanvasElement; from: DOMRect; hidden?: boolean };
// Valores escolhidos na bancada (artefato "Embaralhar", 28/11/2026)
const P = {
  cartaLargura: 180,
  cartaProporcao: 1.45,
  distanciaMontes: 0.9,
  inclinacaoMontes: 75,
  juntar: 0.8,
  arcoJuntar: 160,
  intervaloQueda: 0.035,
  queda: 0.45,
  dobra: 1,
  acertar: 0.5,
  distribuir: 0.62,
  intervaloDistribuir: 0.012,
  espessura: 2,
  perfil: 0.45,
  levantar: 60,
};
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const inOut = (x: number) =>
  x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
const out3 = (x: number) => 1 - Math.pow(1 - x, 3);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function riffleOrder(n: number) {
  // como no embaralhar de verdade: as cartas de baixo de cada monte soltam primeiro e os dois montes
  // acabam juntos; as duas últimas são as de cima, uma de cada monte
  const half = Math.ceil(n / 2);
  const t: [number, number][] = [];
  const add = (from: number, size: number) => {
    for (let k = 0; k < size; k++) {
      // tempo de queda espalhado por igual, com um pouco de acaso (às vezes saem 2 seguidas do mesmo monte)
      const at =
        k === size - 1
          ? 1 + Math.random() * 0.01
          : (k + 0.5 + (Math.random() - 0.5) * 0.9) / size;
      t.push([at, from + k]);
    }
  };
  add(0, half);
  add(half, n - half);
  return t.sort((a, b) => a[0] - b[0]).map(([, i]) => i);
}

// verso: vermelho com o símbolo preto no centro, de plástico brilhante.
// São 16 versões com o reflexo em lugares diferentes: a carta escolhe a versão pelo ângulo e pela dobra,
// então o brilho corre pelo símbolo enquanto ela se mexe.
const LOGO: [number, number][] = [
  [4, 94],
  [41, 94],
  [41, 56],
  [59, 56],
  [59, 94],
  [96, 94],
  [50, 4],
];
function cardBacks(w: number, h: number, dpr: number, count = 16) {
  return Array.from({ length: count }, (_, v) => {
    const g = v / (count - 1); // posição do reflexo, 0 a 1
    const c = document.createElement("canvas");
    c.width = Math.ceil(w * dpr);
    c.height = Math.ceil(h * dpr);
    const x = c.getContext("2d")!;
    x.scale(dpr, dpr);
    x.save();
    x.beginPath();
    x.roundRect(0, 0, w, h, 7);
    x.clip();
    x.fillStyle = "#ff0006";
    x.fillRect(0, 0, w, h);
    // luz macia no vermelho (verniz)
    const r = x.createRadialGradient(
      w * (0.2 + 0.6 * g),
      h * 0.25,
      0,
      w * (0.2 + 0.6 * g),
      h * 0.25,
      h * 0.9,
    );
    r.addColorStop(0, "rgb(255 255 255 / .16)");
    r.addColorStop(1, "rgb(255 255 255 / 0)");
    x.fillStyle = r;
    x.fillRect(0, 0, w, h);
    // o símbolo
    const s = w * 0.46,
      ox = w / 2 - s / 2,
      oy = h / 2 - s / 2;
    const path = new Path2D();
    LOGO.forEach(([a, b], k) =>
      k
        ? path.lineTo(ox + (a * s) / 100, oy + (b * s) / 100)
        : path.moveTo(ox + (a * s) / 100, oy + (b * s) / 100),
    );
    path.closePath();
    const lg = x.createLinearGradient(ox, oy, ox, oy + s);
    lg.addColorStop(0, "#2b2b2b");
    lg.addColorStop(0.45, "#050505");
    lg.addColorStop(1, "#000");
    x.fillStyle = lg;
    x.fill(path);
    // reflexo do plástico: uma faixa clara na diagonal, só dentro do símbolo
    x.save();
    x.clip(path);
    const d = x.createLinearGradient(ox - s * 0.3, oy, ox + s * 1.3, oy + s);
    const p0 = g;
    d.addColorStop(Math.max(0, p0 - 0.12), "rgb(255 255 255 / 0)");
    d.addColorStop(p0, "rgb(255 255 255 / .55)");
    d.addColorStop(Math.min(1, p0 + 0.05), "rgb(255 255 255 / .12)");
    d.addColorStop(Math.min(1, p0 + 0.14), "rgb(255 255 255 / 0)");
    x.fillStyle = d;
    x.fillRect(ox, oy, s, s);
    x.restore();
    // borda de cima do símbolo pegando luz
    x.strokeStyle = "rgb(255 255 255 / .22)";
    x.lineWidth = 0.9;
    x.save();
    x.translate(0, -0.5);
    x.stroke(path);
    x.restore();
    // reflexo geral, bem leve, na carta toda
    const d2 = x.createLinearGradient(0, 0, w, h);
    d2.addColorStop(Math.max(0, g - 0.2), "rgb(255 255 255 / 0)");
    d2.addColorStop(g, "rgb(255 255 255 / .1)");
    d2.addColorStop(Math.min(1, g + 0.2), "rgb(255 255 255 / 0)");
    x.fillStyle = d2;
    x.fillRect(0, 0, w, h);
    x.restore();
    x.strokeStyle = "rgb(0 0 0 / .35)";
    x.lineWidth = 0.8;
    x.beginPath();
    x.roundRect(0.4, 0.4, w - 0.8, h - 0.8, 7);
    x.stroke();
    return c;
  });
}

type Bmp = (CanvasImageSource & { width: number; height: number }) | null;
// cópias reduzidas já prontas (feitas com calma antes do clique, ver prepareCard)
const ready = new WeakMap<HTMLImageElement, Promise<Bmp>>();
// prepara a cópia de uma foto antes da animação: no clique ela já está pronta e nada trava no começo
export function prepareCard(img: HTMLImageElement) {
  let job = ready.get(img);
  if (!job) {
    job = makeBitmap(img);
    ready.set(img, job);
  }
  return job;
}
function bitmap(img: HTMLImageElement | HTMLCanvasElement): Promise<Bmp> {
  return img instanceof HTMLImageElement ? prepareCard(img) : makeBitmap(img);
}

async function makeBitmap(
  img: HTMLImageElement | HTMLCanvasElement,
): Promise<Bmp> {
  try {
    if (img instanceof HTMLCanvasElement) return img;
    if (!img.complete || !img.naturalWidth) {
      img.loading = "eager";
      await Promise.race([
        img.decode(),
        new Promise((r) => setTimeout(r, 900)),
      ]);
    }
    if (!img.naturalWidth) return null;
    // cópia menor: desenhar dezenas de fotos de 1600 px a cada quadro pesaria
    return await createImageBitmap(img, {
      resizeWidth: Math.min(640, img.naturalWidth),
      resizeQuality: "high",
    });
  } catch {
    return img instanceof HTMLImageElement && img.naturalWidth ? img : null;
  }
}

export async function playShuffle(
  cards: Card[],
  order: number[],
  covered: () => void,
  targets: () => Promise<(DOMRect | null)[]>,
) {
  const n = cards.length;
  const dpr = Math.min(2, devicePixelRatio || 1);
  const W = innerWidth,
    H = innerHeight;
  const cw = Math.max(
    70,
    Math.min(P.cartaLargura, W * (P.cartaLargura / 1000)),
  );
  const ch = cw * P.cartaProporcao;
  const cx = W / 2,
    base = H / 2 + 50;
  // todas as cópias são esperadas antes de começar, inclusive as das fotos escondidas (depois do "estou com sorte").
  // Antes, essas chegavam no meio da animação e cada uma subia para a placa de vídeo ali: era a travada do começo.
  // Normalmente já estão prontas (a galeria as prepara em segundo plano), então a espera é zero.
  const bmps: Bmp[] = await Promise.all(cards.map((c) => bitmap(c.img)));
  let to: (DOMRect | null)[] = cards.map(() => null);
  const backs = cardBacks(cw, ch, dpr);
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(W * dpr);
  canvas.height = Math.ceil(H * dpr);
  Object.assign(canvas.style, {
    position: "fixed",
    inset: "0",
    width: W + "px",
    height: H + "px",
    zIndex: "800",
    pointerEvents: "none",
  });
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(dpr, dpr);
  ctx.imageSmoothingQuality = "high";

  // ---------- os dois montes, um de frente para o outro ----------
  // a ponta de dentro de cada carta é a de baixo (y positivo); girar -θ no monte da esquerda e +θ no da direita
  // deixa essas pontas viradas para o meio
  const half = Math.ceil(n / 2);
  const anyHidden = cards.some((c) => c.hidden);
  const th = (P.inclinacaoMontes * Math.PI) / 180;
  const ex =
    (ch / 2) * Math.abs(Math.sin(th)) + (cw / 2) * Math.abs(Math.cos(th)); // meia largura de uma carta girada
  const gap = ex * P.distanciaMontes;
  const sideOf = (i: number) => (i < half ? -1 : 1);
  const kOf = (i: number) => (i < half ? i : i - half);
  const pile = (i: number) => {
    const sd = sideOf(i),
      k = kOf(i);
    return {
      x: cx + sd * gap + sd * k * 0.15,
      y: base - k * P.espessura,
      rot: sd < 0 ? -th : th,
      k,
    };
  };
  const slot = new Array<number>(n);
  order.forEach((i, j) => (slot[i] = j));
  // onde cada carta cai: as metades se intercalam pelas pontas, perto do meio
  const land = (i: number) => {
    const sd = sideOf(i);
    return {
      x: cx + sd * gap * 0.62,
      y: base - slot[i] * P.espessura * 0.5,
      rot: sd < 0 ? -th : th,
    };
  };
  const deck = (i: number) => ({
    x: cx,
    y: base - slot[i] * P.espessura,
    rot: 0,
  });

  // ---------- tempos ----------
  const GD = P.juntar,
    gStag = Math.min(0.006, 0.28 / n),
    R0 = GD + n * gStag + 0.3;
  const dt = P.intervaloQueda,
    FL = P.queda;
  const relT = (i: number) => R0 + slot[i] * dt;
  const S0 = R0 + n * dt + FL,
    SD = P.acertar,
    D0 = S0 + SD + 0.05;
  const dealOrder = [...order].reverse();
  const dRank = new Array<number>(n);
  dealOrder.forEach((i, r) => (dRank[i] = r));
  let nShown = 0,
    dStag = 0,
    DD = P.distribuir,
    END = Infinity;
  const PULL = 0.55; // s para puxar a carta do meio (estou com sorte)

  // desenha uma carta. sq = achatamento da mesa; bend = quanto a ponta de dentro entorta (0 a 1)
  function draw(
    i: number,
    x: number,
    y: number,
    w: number,
    h: number,
    rot: number,
    flip: number,
    dk: number,
    alpha: number,
    sq: number,
    bend = 0,
    detail = 1,
  ) {
    if (alpha <= 0.002) return;
    const face = flip >= 0,
      sx = Math.max(0.001, Math.abs(flip));
    // reflexo: muda com o ângulo, com a dobra e com o lugar na tela
    const gl =
      ((((rot / Math.PI) * 1.4 + bend * 0.8 + (x / W) * 0.6) % 1) + 1) % 1;
    const back = backs[Math.round(gl * (backs.length - 1))];
    if (!face && bend > 0.01) {
      // a carta entortando: a parte reta numa peça só; a metade de dentro em faixas finas que sobem numa curva
      // as cartas do meio do monte quase não aparecem: menos faixas (mais leve, mantém 120 quadros)
      const bw = back.width,
        bh = back.height,
        B = 0.55,
        N = detail < 1 ? 8 : Math.max(24, Math.round((h * B) / 2));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, sq);
      ctx.rotate(rot);
      ctx.drawImage(
        back,
        0,
        0,
        bw,
        (1 - B) * bh + 1,
        -w / 2,
        -h / 2,
        w,
        (1 - B) * h + 0.6,
      );
      ctx.restore();
      let yl = -h / 2 + (1 - B) * h; // onde a próxima faixa começa (a parte levantada fica um pouco mais curta)
      for (let j = 0; j < N; j++) {
        const c0 = j / N,
          c1 = (j + 1) / N,
          cm = (c0 + c1) / 2;
        const z = bend * P.levantar * cm * cm;
        const len = ((B * h) / N) * (1 - 0.3 * bend * cm);
        ctx.save();
        ctx.translate(x, y - z);
        ctx.scale(1, sq);
        ctx.rotate(rot);
        ctx.drawImage(
          back,
          0,
          (1 - B + c0 * B) * bh,
          bw,
          (B / N) * bh,
          -w / 2,
          yl,
          w,
          len + 0.7,
        );
        ctx.restore();
        yl += len;
      }
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.scale(1, sq);
    ctx.rotate(rot);
    ctx.scale(sx, 1);
    const r = 7 * dk;
    // espessura: borda vermelho-escura embaixo (vira a lateral do maço quando empilhadas)
    if (dk > 0.01) {
      ctx.fillStyle = `rgb(120 14 0 / ${dk})`;
      ctx.beginPath();
      ctx.roundRect(-w / 2, -h / 2 + 2.2 / Math.max(0.2, sq), w, h, r);
      ctx.fill();
    }
    if (face) {
      const b = bmps[i];
      ctx.beginPath();
      ctx.roundRect(-w / 2, -h / 2, w, h, r);
      ctx.save();
      ctx.clip();
      if (b) {
        const bw = b.width,
          bh = b.height,
          s = Math.max(w / bw, h / bh),
          sw = w / s,
          sh = h / s;
        ctx.drawImage(
          b,
          (bw - sw) / 2,
          (bh - sh) / 2,
          sw,
          sh,
          -w / 2,
          -h / 2,
          w,
          h,
        );
      } else {
        ctx.fillStyle = "#ff0006";
        ctx.fillRect(-w / 2, -h / 2, w, h);
      }
      ctx.restore();
      if (dk > 0.01) {
        ctx.strokeStyle = `rgb(255 255 255 / ${0.9 * dk})`;
        ctx.lineWidth = 3 * dk;
        ctx.stroke();
      }
    } else ctx.drawImage(back, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  function frameAt(t: number) {
    ctx.clearRect(0, 0, W, H);
    const layers: [number, () => void][] = [];
    // as pontas começam a entortar um pouco antes da primeira queda
    const ramp = inOut(clamp01((t - (R0 - 0.3)) / 0.3)) * P.dobra;
    for (let i = 0; i < n; i++) {
      const f = cards[i].from,
        fx = f.left + f.width / 2,
        fy = f.top + f.height / 2,
        p = pile(i),
        rt = relT(i);
      if (t < rt) {
        // 1. da grade para o monte (vira o verso, gira e deita na mesa); depois espera, entortando a ponta
        // depois do "estou com sorte" todas saem juntas: as escondidas abrem por trás da carta à mostra,
        // que fica por cima até virar (sem defasagem, nenhuma aparece no lugar dela)
        const g = inOut(clamp01((t - (anyHidden ? 0 : i * gStag)) / GD));
        const x = lerp(fx, p.x, g),
          y = lerp(fy, p.y, g) - Math.sin(g * Math.PI) * P.arcoJuntar;
        // o monte inteiro entorta junto (as de cima um pouco mais, como sob o polegar)
        const bend =
          g >= 1 ? ramp * (0.8 + (0.2 * p.k) / Math.max(1, half - 1)) : 0;
        const size = i < half ? half : n - half;
        const detail = size - 1 - p.k < 4 || p.k < 2 ? 1 : 0; // a de cima, as logo abaixo e as que estão para soltar
        layers.push([
          anyHidden && g < 0.5 ? (cards[i].hidden ? 100 + p.k : 5000) : 1000 + p.k * 2 + (i < half ? 0 : 1),
          () =>
            draw(
              i,
              x,
              y,
              lerp(f.width, cw, g),
              lerp(f.height, ch, g),
              lerp(0, p.rot, g),
              cards[i].hidden ? -1 : Math.cos(g * Math.PI),
              g,
              1,
              lerp(1, P.perfil, g),
              bend,
              detail,
            ),
        ]);
      } else if (t < D0) {
        const L = land(i),
          q = clamp01((t - rt) / FL);
        if (q < 1) {
          // 2. solta da ponta entortada (por baixo do que sobrou do monte) e cai intercalada no meio
          const e = out3(q);
          const x = lerp(p.x, L.x, e),
            y = lerp(p.y, L.y, e);
          layers.push([
            500 + slot[i],
            () =>
              draw(
                i,
                x,
                y,
                cw,
                ch,
                p.rot,
                -1,
                1,
                1,
                P.perfil,
                P.dobra * (1 - e),
              ),
          ]);
        } else {
          // 3. as duas metades se juntam num maço só
          const e = inOut(clamp01((t - S0) / Math.max(0.001, SD))),
            D = deck(i);
          layers.push([
            500 + slot[i],
            () =>
              draw(
                i,
                lerp(L.x, D.x, e),
                lerp(L.y, D.y, e),
                cw,
                ch,
                lerp(L.rot, D.rot, e),
                -1,
                1,
                1,
                P.perfil,
              ),
          ]);
        }
      } else {
        // 4. do maço para o novo lugar, virando para a frente
        const tg = to[i],
          D = deck(i);
        if (nShown === 1) {
          // "estou com sorte": a carta do meio é puxada para fora do maço; depois sobe, vira e vai para o lugar.
          // as outras somem quando ela já saiu
          if (!tg) {
            const a = 1 - clamp01((t - D0 - PULL - 0.1) / 0.35);
            layers.push([
              500 + slot[i],
              () => draw(i, D.x, D.y, cw, ch, 0, -1, 1, a, P.perfil),
            ]);
            continue;
          }
          const pu = inOut(clamp01((t - D0) / PULL));
          const px = D.x + pu * cw * 1.05,
            py = D.y - pu * 6;
          const r = clamp01((t - D0 - PULL - 0.12) / DD),
            e = inOut(r);
          const x = lerp(px, tg.left + tg.width / 2, e),
            y =
              lerp(py, tg.top + tg.height / 2, e) - Math.sin(e * Math.PI) * 70;
          // enquanto sai, fica entre as cartas de cima e as de baixo; depois de sair, por cima de tudo
          layers.push([
            pu < 0.85 && r === 0 ? 500 + slot[i] : 9999,
            () =>
              draw(
                i,
                x,
                y,
                lerp(cw, tg.width, e),
                lerp(ch, tg.height, e),
                0,
                -Math.cos(e * Math.PI),
                1 - e,
                1,
                lerp(P.perfil, 1, e),
              ),
          ]);
          continue;
        }
        if (!tg) {
          const a = 1 - clamp01((t - D0) / 0.3);
          layers.push([
            500 + slot[i],
            () => draw(i, D.x, D.y, cw, ch, 0, -1, 1, a, P.perfil),
          ]);
          continue;
        }
        const d = clamp01((t - D0 - dRank[i] * dStag) / DD),
          e = inOut(d);
        const x = lerp(D.x, tg.left + tg.width / 2, e),
          y =
            lerp(D.y, tg.top + tg.height / 2, e) -
            Math.sin(e * Math.PI) * (nShown > 1 ? 30 : 60);
        layers.push([
          d > 0 ? 9000 - dRank[i] : 500 + slot[i],
          () =>
            draw(
              i,
              x,
              y,
              lerp(cw, tg.width, e),
              lerp(ch, tg.height, e),
              0,
              -Math.cos(e * Math.PI),
              1 - e,
              1,
              lerp(P.perfil, 1, e),
            ),
        ]);
      }
    }
    layers.sort((a, b) => a[0] - b[0]);
    for (const [, fn] of layers) fn();
  }

  // Aquece: o primeiro desenho de cada foto a envia para a placa de vídeo (leva uns décimos com dezenas de fotos).
  // Faz isso com o canvas ainda invisível e a grade parada na tela; só então as cartas aparecem e se movem.
  canvas.style.opacity = "0";
  for (const b of bmps) if (b) ctx.drawImage(b, 0, 0, 2, 2);
  for (const bk of backs) ctx.drawImage(bk, 0, 0, 2, 2);
  ctx.clearRect(0, 0, W, H);
  await new Promise((r) =>
    requestAnimationFrame(() => requestAnimationFrame(r)),
  );
  canvas.style.opacity = "1";
  frameAt(0);
  covered();

  // A grade só é reordenada quando o maço já está acertado e parado (antes de distribuir):
  // reordenar dezenas de fotos trava a página por uns décimos; com tudo parado, ninguém vê.
  // O relógio da animação para enquanto isso, então nada pula.
  await new Promise<void>((resolve) => {
    let t0 = 0;
    let measured = false;
    const frame = (now: number) => {
      if (!t0) t0 = now;
      const t = (now - t0) / 1000;
      if (!measured && t >= D0) {
        measured = true;
        frameAt(D0);
        const stop = performance.now();
        targets().then((r) => {
          to = r;
          nShown = to.filter(Boolean).length;
          dStag = nShown > 1 ? P.intervaloDistribuir : 0;
          DD = nShown > 1 ? P.distribuir : P.distribuir * 1.37;
          END = nShown > 1 ? D0 + nShown * dStag + DD : D0 + PULL + 0.12 + DD;
          // volta exatamente de onde parou
          requestAnimationFrame((n2) => {
            t0 += n2 - stop + (t - D0) * 1000;
            frame(n2);
          });
        });
        return;
      }
      frameAt(t);
      if (t < END) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });
  return () => {
    canvas.style.transition = "opacity .14s linear";
    canvas.style.opacity = "0";
    setTimeout(() => canvas.remove(), 160);
    cards.forEach((c) => c.img instanceof HTMLImageElement && ready.delete(c.img));
    bmps.forEach((b) => (b as ImageBitmap | null)?.close?.());
  };
}
