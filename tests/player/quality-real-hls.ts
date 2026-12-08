// Use the real engine; expose instances only to loopback browser acceptance.
import Hls from "hls.js";
export const instances: Hls[] = [];
export default class ObservedHls extends Hls {
  constructor(config: ConstructorParameters<typeof Hls>[0]) {
    super(config);
    instances.push(this);
  }
}
