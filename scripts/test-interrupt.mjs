// Quick check: interrupt aborts an in-flight turn and DTMF 1 repeats the last answer.
import WebSocket from "ws";

const ws = new WebSocket("ws://localhost:3000/relay");
const received = [];
ws.on("open", async () => {
  ws.send(JSON.stringify({ type: "setup", callSid: "CAINTERRUPT", from: "+6281", to: "+1800" }));
  await new Promise((r) => setTimeout(r, 200));
  // Start a turn, then interrupt it immediately (before the LLM answers).
  ws.send(JSON.stringify({ type: "prompt", voicePrompt: "harga bitcoin berapa?", last: true }));
  await new Promise((r) => setTimeout(r, 50));
  ws.send(JSON.stringify({ type: "interrupt", utteranceUntilInterrupt: "harga", durationUntilInterruptMs: 100 }));
  // Give the aborted turn time to (not) answer.
  await new Promise((r) => setTimeout(r, 4000));
  console.log("text tokens after interrupt:", received.length, "(expect 0)");
  // Normal turn, then DTMF 1 to repeat.
  ws.send(JSON.stringify({ type: "prompt", voicePrompt: "harga XRP berapa?", last: true }));
  await new Promise((r) => setTimeout(r, 8000));
  console.log("text tokens after normal turn:", received.length, "(expect >= 1)");
  const last = received[received.length - 1];
  ws.send(JSON.stringify({ type: "dtmf", digit: "1" }));
  await new Promise((r) => setTimeout(r, 2000));
  console.log("text tokens after DTMF 1:", received.length, "(expect one more, repeat)");
  console.log("repeat matches last answer:", received[received.length - 1] === last);
  ws.close();
  process.exit(0);
});
ws.on("message", (raw) => {
  const msg = JSON.parse(raw.toString());
  if (msg.type === "text") received.push(msg.token);
});
ws.on("error", (e) => {
  console.error(e.message);
  process.exit(1);
});
