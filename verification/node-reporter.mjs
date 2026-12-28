import { appendFileSync } from "node:fs";
import { relative } from "node:path";
import { spec } from "node:test/reporters";
import { Readable } from "node:stream";

export default async function* reporter(events) {
  async function* record() {
    for await (const event of events) {
      const {type, data} = event;
      if (process.env.ANYA_TEST_EVENTS && data.file && (type === "test:pass" || type === "test:fail")) {
        const status = data.skip || data.todo ? "skipped" : type === "test:fail" ? "failed" : "passed";
        appendFileSync(process.env.ANYA_TEST_EVENTS, JSON.stringify({
          file:relative(process.cwd(), data.file), name:data.name, status,
        }) + "\n");
      }
      yield event;
    }
  }
  yield* Readable.from(record()).pipe(new spec());
}
