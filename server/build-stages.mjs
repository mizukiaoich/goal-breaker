// index.html のステージデータから、ステージごとの理論上の最高点を計算する(ありえない点数を拒否するため)
import { readFileSync, writeFileSync } from 'node:fs';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const stages = JSON.parse(/<script type="application\/json" id="stageData">([\s\S]*?)<\/script>/.exec(html)[1]);
const src = /\n  score: (\{[\s\S]*?\}),\n/.exec(html)[1], P = Function(`return (${src})`)(), maxLives = +/maxLives: (\d+)/.exec(html)[1];
const max = stages.map((s) => {
  const cells = [...s.rows.join('')].filter((c) => c !== '.' && c !== 'S'), n = cells.length;
  const blocks = cells.reduce((t, c) => t + (/\d/.test(c) ? P.perHp * c : { B: P.bomb, P: P.pierce, '?': P.special }[c] ?? P.normal), 0) + P.combo * n * (n - 1) / 2;
  const enemies = s.characters.filter((c) => c.type === 'robot' || c.type === 'keeper').length;
  const items = enemies + cells.filter((c) => c === '?').length + s.characters.reduce((t, c) => t + (c.drops?.length || 0), 0);
  return blocks + enemies * P.enemy + items * P.item + n * P.coin + 3 * P.goal + P.hatTrick + (P.maxGoals - 3) * P.goalAfterHat + P.maxPasses * P.pass + P.clear + P.noMiss + maxLives * P.life;
});
writeFileSync(new URL('src/stages.generated.js', import.meta.url), `// 自動生成。手で編集しない\nexport const MAX_SCORES = ${JSON.stringify(max)};\n`);
console.log('最高点の上限:', max.join(', '));
