// A stand-in for an OpenTelemetry collector, for CI: accepts OTLP over HTTP and appends every
// request body to one file per signal, so a check can look at what the API really sent.
//
//   node .github/scripts/otlp-receiver.mjs <folder> [port]
//
// It writes <folder>/traces.bin and <folder>/metrics.bin. The bodies are protobuf, which keeps
// strings as plain text, so `grep -a` finds a route, an attribute or a value that shouldn't be
// there without decoding anything. Plain Node, nothing to install.
//
// Start the API with OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:<port> and
// OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf (the default protocol is gRPC, which this isn't).

import { appendFileSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";

const folder = process.argv[2];
const port = Number(process.argv[3] ?? 4318);
if (!folder) {
  console.error("Usage: otlp-receiver.mjs <folder> [port]");
  process.exit(1);
}

mkdirSync(folder, { recursive: true });

const files = { "/v1/traces": "traces.bin", "/v1/metrics": "metrics.bin" };

createServer((request, response) => {
  const file = files[request.url];
  if (request.method !== "POST" || !file) {
    response.writeHead(404).end();
    return;
  }

  const chunks = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    appendFileSync(`${folder}/${file}`, Buffer.concat(chunks));
    // An empty protobuf message: "all accepted".
    response.writeHead(200, { "Content-Type": "application/x-protobuf" }).end();
  });
}).listen(port, "127.0.0.1", () => {
  console.log(`OTLP receiver on http://localhost:${port}, writing to ${folder}`);
});
