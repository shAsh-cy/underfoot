"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.Job = exports.everything = exports.other = exports.again = void 0;
exports.run = run;
exports.default = main;
const everything = __importStar(require("./middle.js"));
exports.everything = everything;
const middle_js_1 = require("./middle.js");
var middle_js_2 = require("./middle.js");
Object.defineProperty(exports, "again", { enumerable: true, get: function () { return middle_js_2.again; } });
Object.defineProperty(exports, "other", { enumerable: true, get: function () { return middle_js_2.other; } });
function run(a) {
    return (0, middle_js_1.low)(a);
}
function main(a) {
    return run(a);
}
class Job {
    start() {
        return run('1');
    }
    stop() {
        return 'stop';
    }
}
exports.Job = Job;
