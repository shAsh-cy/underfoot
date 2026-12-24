Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
// \0rolldown/runtime.js
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJSMin = (cb, mod) => () => (mod || (cb((mod = { exports: {} }).exports, mod, mod.exports), cb = null), mod.exports);
var __exportAll = (all, flags) => {
	let target = Object.setPrototypeOf({}, null);
	for (var name in all) __defProp(target, name, {
		get: all[name],
		enumerable: true
	});
	if (!(flags & 1)) __defProp(target, Symbol.toStringTag, { value: "Module" });
	return flags & 2 ? target : Object.preventExtensions(target);
};
var __copyProps = (to, from, except, desc) => {
	if (from && typeof from === "object" || typeof from === "function") {
		for (let key of __getOwnPropNames(from)) if (!__hasOwnProp.call(to, key) && key !== except) {
			desc = __getOwnPropDesc(from, key);
			__defProp(to, key, {
				get: desc && desc.get && !desc.configurable ? desc.get : () => from[key],
				enumerable: !desc || desc.enumerable
			});
		}
	}
	return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule || !__hasOwnProp.call(mod, "default") ? __defProp(target, "default", {
	value: mod,
	enumerable: true
}) : target, mod));
// low.cjs
var require_low = /* @__PURE__ */ __commonJSMin(((exports, module, this$1) => {
	var define;
	(function(root, factory) {
		if (typeof define === "function" && define.amd) define(["exports"], factory);
		else if (typeof exports === "object" && typeof module !== "undefined") factory(exports);
		else factory(root.low = {});
	})(this$1, function(exports) {
		function low(a) {
			return `${a}OLD`;
		}
		exports.low = low;
		exports.other = (a) => a;
	});
}));
// early.cjs
var require_early = /* @__PURE__ */ __commonJSMin(((exports) => {
	exports.early = 1;
}));
// late.js
var import_low = /* @__PURE__ */ __toESM(require_low());
var import_early = require_early();
var late_exports = /* @__PURE__ */ __exportAll({ start: () => start });
const start = (a) => a + 1;
// index.js
const run = (a) => import_low.default.low(a);
const again = (a) => import_low.default.other(a) + import_early.early;
exports.again = again;
Object.defineProperty(exports, "late", {
	enumerable: true,
	get: function() {
		return late_exports;
	}
});
exports.run = run;
