Object.defineProperties(exports, {
	__esModule: { value: true },
	[Symbol.toStringTag]: { value: "Module" }
});
// \0rolldown/runtime.js
var __defProp = Object.defineProperty;
var __exportAll = (all, flags) => {
	let target = Object.setPrototypeOf({}, null);
	for (var name in all) __defProp(target, name, {
		get: all[name],
		enumerable: true
	});
	if (!(flags & 1)) __defProp(target, Symbol.toStringTag, { value: "Module" });
	return flags & 2 ? target : Object.preventExtensions(target);
};
// low.js
function low(a) {
	return `${a}OLD`;
}
function other(a) {
	return a;
}
// middle.js
var middle_exports = /* @__PURE__ */ __exportAll({
	VALUE: () => 1,
	again: () => other,
	low: () => low,
	other: () => other
});
// index.js
function run(a) {
	return low(a);
}
function main(a) {
	return run(a);
}
var Job = class {
	start() {
		return run("1");
	}
	stop() {
		return "stop";
	}
};
exports.Job = Job;
exports.again = other;
exports.default = main;
Object.defineProperty(exports, "everything", {
	enumerable: true,
	get: function() {
		return middle_exports;
	}
});
exports.other = other;
exports.run = run;
