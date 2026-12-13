// Papo Kindle: servidor sem dependências. Rode com: node server.js
const http = require("http"), fs = require("fs"), crypto = require("crypto"), path = require("path");

// Só estas contas existem. Não há cadastro.
const USERS = { gaelgods: "81180631", lauren: "lauren" };
// Para chamadas entre redes diferentes (4G etc.), adicione um servidor TURN aqui:
// { urls: "turn:HOST:3478", username: "USUARIO", credential: "SENHA" }
const ICE = [{ urls: "stun:stun.l.google.com:19302" }];

const DB = path.join(__dirname, "mensagens.json");
let msgs = [];
try { msgs = JSON.parse(fs.readFileSync(DB, "utf8")); } catch (e) {}
const sessions = new Map(), fails = {};
let call = null;

function send(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

function api(url, b, res) {
  if (url === "/login") {
    const u = String(b.user || "").trim().toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(USERS, u)) return send(res, 403, { error: "Usuário ou senha errados." });
    const f = fails[u] || (fails[u] = { n: 0, until: 0 });
    if (Date.now() < f.until) return send(res, 429, { error: "Muitas tentativas. Espere 5 minutos." });
    if (USERS[u] !== String(b.pass)) {
      if (++f.n >= 10) { f.n = 0; f.until = Date.now() + 300000; }
      return send(res, 403, { error: "Usuário ou senha errados." });
    }
    f.n = 0;
    const token = crypto.randomBytes(24).toString("hex");
    sessions.set(token, u);
    return send(res, 200, { token, user: u });
  }
  const me = sessions.get(b.token);
  if (!me) return send(res, 401, { error: "Entre de novo." });
  if (call && !call.answer && Date.now() - call.at > 60000) call = null;

  if (url === "/msg") {
    const text = String(b.text || "").trim().slice(0, 1000);
    if (text) {
      msgs.push({ id: Math.max(Date.now(), msgs.length ? msgs[msgs.length - 1].id + 1 : 0), from: me, text });
      msgs = msgs.slice(-200);
      fs.writeFile(DB, JSON.stringify(msgs), () => {});
    }
  } else if (url === "/call") {
    if (call) return send(res, 409, { error: "Já existe uma chamada. Toque em Desligar." });
    call = { id: crypto.randomBytes(6).toString("hex"), from: me, video: !!b.video, offer: b.offer, answer: null, at: Date.now() };
  } else if (url === "/answer") {
    if (!call || call.id !== b.id || call.from === me || call.answer) return send(res, 409, { error: "Chamada encerrada." });
    call.answer = b.answer;
  } else if (url === "/hangup") {
    if (call && (!b.id || call.id === b.id)) call = null;
  } else if (url !== "/poll") {
    return send(res, 404, { error: "Não encontrado." });
  }
  const since = Number(b.since) || 0;
  send(res, 200, { msgs: msgs.filter(m => m.id > since), call, ice: ICE });
}

http.createServer((req, res) => {
  if (req.method === "GET") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(fs.readFileSync(path.join(__dirname, "index.html")));
  }
  let body = "";
  req.on("data", d => { body += d; if (body.length > 100000) req.destroy(); });
  req.on("end", () => {
    let b;
    try { b = JSON.parse(body) || {}; } catch (e) { return send(res, 400, { error: "Pedido inválido." }); }
    api(req.url, b, res);
  });
}).listen(process.env.PORT || 3000, () => console.log("Papo Kindle na porta " + (process.env.PORT || 3000)));
