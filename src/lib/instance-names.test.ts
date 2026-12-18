import { expect } from "chai";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { INSTANCE_NAMES } from "./instance-names";

describe("instance object names", () => {
	it("match io-package.json", () => {
		const pack = JSON.parse(readFileSync(join(__dirname, "../../io-package.json"), "utf8"));
		for (const obj of pack.instanceObjects) {
			expect(INSTANCE_NAMES[obj._id], obj._id).to.deep.equal(obj.common.name);
		}
	});
});
