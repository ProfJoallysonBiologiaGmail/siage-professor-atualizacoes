// Gera um pacote novo das extensões para a atualização automática do SIAGE Professor.
// Uso: node publicar-extensoes.js <pasta-extensoes (notas, presenca, registro já com os ajustes do app)> <chave-privada.pem> <pasta extensoes/ do repositório> [appMinimo]
// A chave privada fica só nos arquivos do projeto; nunca vai para o GitHub.
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");

const [origem, chave, destino, appMinimo = "3.0.0"] = process.argv.slice(2);
if (!origem || !chave || !destino) { console.error("uso: node publicar-extensoes.js <origem> <chave.pem> <destino> [appMinimo]"); process.exit(1); }
const IDS = ["notas", "presenca", "registro"];

let anterior = 0;
try { anterior = JSON.parse(fs.readFileSync(path.join(destino, "pacote.json"), "utf8")).pacote; } catch (e) {}
const numero = Number(process.env.PACOTE || anterior + 1);

const arquivos = {};
function juntar(dir, rel) {
  for (const nome of fs.readdirSync(dir).sort()) {
    const arq = path.join(dir, nome), r = rel ? `${rel}/${nome}` : nome;
    if (fs.statSync(arq).isDirectory()) juntar(arq, r);
    else if (!/\.(orig|rej)$/.test(nome)) arquivos[r] = fs.readFileSync(arq).toString("base64");
  }
}
for (const id of IDS) juntar(path.join(origem, id), id);
const versoes = Object.fromEntries(IDS.map((id) => [id, JSON.parse(fs.readFileSync(path.join(origem, id, "manifest.json"), "utf8")).version]));

const gz = zlib.gzipSync(Buffer.from(JSON.stringify(arquivos)), { level: 9 });
const arquivo = `pacote-${numero}.json.gz`;
const info = { pacote: numero, appMinimo, versoes, criado: new Date().toISOString(), arquivo, sha256: crypto.createHash("sha256").update(gz).digest("hex") };
info.assinatura = crypto.sign(null, Buffer.from(JSON.stringify(info)), fs.readFileSync(chave, "utf8")).toString("base64");

fs.mkdirSync(destino, { recursive: true });
for (const d of fs.readdirSync(destino)) if (/^pacote-\d+\.json\.gz$/.test(d) && d !== arquivo) fs.rmSync(path.join(destino, d));
fs.writeFileSync(path.join(destino, arquivo), gz);
fs.writeFileSync(path.join(destino, "pacote.json"), JSON.stringify(info, null, 2) + "\n");
console.log(`pacote ${numero}: ${Object.keys(arquivos).length} arquivos, ${(gz.length / 1024).toFixed(0)} KB`, versoes);
