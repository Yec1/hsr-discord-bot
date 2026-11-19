import ts from "typescript";
import { createHash } from "node:crypto";
import { SUB_STAT_ICONS } from "./relicAffix.js";

export const FRIBBELS_REPOSITORY = "fribbels/hsr-optimizer";
export const GAME_DATA_PATH = "src/data/game_data.json";
export const CONSTANTS_PATH = "src/lib/constants/constants.ts";
export const SCALING_PATH = "src/lib/relics/scoring/scoringConstants.ts";
export const CHARACTER_PREFIX = "src/lib/conditionals/character/";
export const SCORING_SCHEMA = 2;

export interface ScoringWeights {
	main: Record<string, Record<string, number>>;
	weight: Record<string, number>;
	max: number;
}
export interface ScoringProfile extends ScoringWeights {
	name: string;
	sourceCharacterId: string;
	sourcePath: string;
	contentHash: string;
}
export interface ScoringSnapshot {
	schemaVersion: 2;
	source: typeof FRIBBELS_REPOSITORY;
	revision: string;
	updatedAt: string;
	contentHash: string;
	characters: Record<string, ScoringProfile>;
}

const STAT_TYPES: Record<string, string> = {
	HP: "HPDelta", ATK: "AttackDelta", DEF: "DefenceDelta",
	"HP%": "HPAddedRatio", "ATK%": "AttackAddedRatio", "DEF%": "DefenceAddedRatio",
	SPD: "SpeedDelta", "CRIT Rate": "CriticalChanceBase", "CRIT DMG": "CriticalDamageBase",
	"Effect Hit Rate": "StatusProbabilityBase", "Effect RES": "StatusResistanceBase",
	"Break Effect": "BreakDamageAddedRatioBase", "Energy Regeneration Rate": "SPRatioBase",
	"Outgoing Healing Boost": "HealRatioBase", "Physical DMG Boost": "PhysicalAddedRatio",
	"Fire DMG Boost": "FireAddedRatio", "Ice DMG Boost": "IceAddedRatio",
	"Lightning DMG Boost": "ThunderAddedRatio", "Wind DMG Boost": "WindAddedRatio",
	"Quantum DMG Boost": "QuantumAddedRatio", "Imaginary DMG Boost": "ImaginaryAddedRatio"
};
const PART_SLOTS: Record<string, string> = { Body: "3", Feet: "4", PlanarSphere: "5", LinkRope: "6" };
const PERCENT_STATS = ["HPAddedRatio", "AttackAddedRatio", "DefenceAddedRatio"];
const DAMAGE_STATS = ["Physical", "Fire", "Ice", "Thunder", "Wind", "Quantum", "Imaginary"].map(s => `${s}AddedRatio`);
const LEGAL_MAIN: Record<string, string[]> = {
	"1": ["HPDelta"], "2": ["AttackDelta"],
	"3": [...PERCENT_STATS, "CriticalChanceBase", "CriticalDamageBase", "HealRatioBase", "StatusProbabilityBase"],
	"4": [...PERCENT_STATS, "SpeedDelta"], "5": [...PERCENT_STATS, ...DAMAGE_STATS],
	"6": [...PERCENT_STATS, "BreakDamageAddedRatioBase", "SPRatioBase"]
};
const SUB_TYPES = Object.keys(SUB_STAT_ICONS);

function requireCondition(value: unknown, message: string): asserts value {
	if (!value) throw new Error(message);
}
function record(value: unknown): value is Record<string, any> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function contentHash(value: unknown): string {
	// Sort all object keys so file ordering cannot change a score version.
	return createHash("sha256").update(JSON.stringify(value, (_, v) => record(v)
		? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v)).digest("hex");
}

/** Average of the six legal, best-case five-star relics (four initial rolls + five upgrades). */
export function scoringMaximum(main: ScoringWeights["main"], weight: ScoringWeights["weight"]): number {
	let total = 0;
	for (const slot of Object.keys(LEGAL_MAIN)) {
		const possible = Object.keys(main[slot] ?? {}).filter(stat => main[slot]![stat] === 1);
		requireCondition(possible.length, `Missing recommended main stat: ${slot}`);
		total += Math.max(...possible.map(stat => {
			const best = SUB_TYPES.filter(s => s !== stat).map(s => weight[s]!).sort((a, b) => b - a);
			return 1.2 * (6 * best[0]! + best[1]! + best[2]! + best[3]!);
		}));
	}
	return Number((total / 6).toFixed(6));
}

function unwrap(node: ts.Expression): ts.Expression {
	while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) node = node.expression;
	return node;
}
function variables(source: string, path: string): Map<string, ts.Expression> {
	const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	requireCondition(!(file as any).parseDiagnostics?.length, `Invalid TypeScript: ${path}`);
	const vars = new Map<string, ts.Expression>();
	for (const stmt of file.statements) if (ts.isVariableStatement(stmt)) {
		for (const v of stmt.declarationList.declarations) if (ts.isIdentifier(v.name) && v.initializer) vars.set(v.name.text, v.initializer);
	}
	return vars;
}
function object(node: ts.Expression | undefined): ts.ObjectLiteralExpression {
	requireCondition(node, "Missing object");
	const unwrapped = unwrap(node);
	requireCondition(ts.isObjectLiteralExpression(unwrapped), "Expected a literal object");
	return unwrapped;
}
function field(node: ts.ObjectLiteralExpression, name: string): ts.ObjectLiteralElementLike | undefined {
	return node.properties.find(p => p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === name);
}
function initializer(node: ts.ObjectLiteralExpression, name: string): ts.Expression {
	const value = field(node, name);
	requireCondition(value && ts.isPropertyAssignment(value), `Missing literal field: ${name}`);
	return value.initializer;
}
type Literal = string | number | Literal[] | { [key: string]: Literal };
/** Deliberately supports data literals only. Calls, imports, spreads and arbitrary code are never evaluated. */
function literal(node: ts.Expression, symbols: Record<string, Record<string, Literal>>): Literal {
	node = unwrap(node);
	if (ts.isStringLiteral(node) || ts.isNumericLiteral(node)) return ts.isNumericLiteral(node) ? Number(node.text) : node.text;
	if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
		const value = symbols[node.expression.text]?.[node.name.text];
		requireCondition(value !== undefined, `Unknown constant: ${node.getText()}`);
		return value;
	}
	if (ts.isArrayLiteralExpression(node)) return node.elements.map(n => literal(n, symbols));
	if (ts.isObjectLiteralExpression(node)) {
		const values: Record<string, Literal> = {};
		for (const p of node.properties) {
			requireCondition(ts.isPropertyAssignment(p), "Only explicit properties are supported");
			const key = ts.isComputedPropertyName(p.name) ? literal(p.name.expression, symbols)
				: ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : undefined;
			requireCondition(typeof key === "string" && !Object.hasOwn(values, key) && key !== "__proto__", "Invalid or duplicate property");
			values[key] = literal(p.initializer, symbols);
		}
		return values;
	}
	throw new Error(`Unsupported scoring expression: ${node.getText().slice(0, 100)}`);
}
function returnedObject(node: ts.ConciseBody | ts.Block): ts.ObjectLiteralExpression {
	if (!ts.isBlock(node)) return object(node);
	requireCondition(node.statements.length === 1 && ts.isReturnStatement(node.statements[0]!), "Expected a single return");
	return object((node.statements[0] as ts.ReturnStatement).expression);
}
function scoringObject(config: ts.ObjectLiteralExpression, vars: Map<string, ts.Expression>): ts.ObjectLiteralExpression {
	const scoring = field(config, "scoring");
	if (scoring && ts.isPropertyAssignment(scoring)) return object(scoring.initializer);
	requireCondition(scoring && ts.isGetAccessorDeclaration(scoring) && scoring.body?.statements.length === 1, "Missing scoring getter");
	const stmt = scoring.body.statements[0]!;
	requireCondition(ts.isReturnStatement(stmt) && stmt.expression, "Missing scoring return");
	const call = unwrap(stmt.expression);
	requireCondition(ts.isCallExpression(call) && ts.isIdentifier(call.expression) && call.arguments.length === 0, "Unsupported scoring getter");
	const fn = vars.get(call.expression.text);
	requireCondition(fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) && fn.parameters.length === 0, "Unsupported scoring function");
	return returnedObject(fn.body);
}

export function buildScoringSnapshot(sources: ReadonlyMap<string, string>, revision: string, updatedAt: string): ScoringSnapshot {
	const source = (path: string) => { const s = sources.get(path); requireCondition(s, `Missing source: ${path}`); return s; };
	const constants = variables(source(CONSTANTS_PATH), CONSTANTS_PATH);
	const symbols: Record<string, Record<string, Literal>> = {};
	for (const name of ["Stats", "Parts"]) symbols[name] = literal(object(constants.get(name)), symbols) as Record<string, Literal>;
	const partsMain = literal(object(constants.get("PartsMainStats")), symbols) as Record<string, Literal[]>;
	const scaling = variables(source(SCALING_PATH), SCALING_PATH);
	const flatScale = literal(object(scaling.get("FLAT_STAT_SCALING")), symbols) as Record<string, number>;
	for (const key of ["HP", "ATK", "DEF"]) requireCondition(Number.isFinite(flatScale[key]) && flatScale[key]! >= 0 && flatScale[key]! <= 1, `Invalid flat scaling: ${key}`);
	const game = JSON.parse(source(GAME_DATA_PATH));
	requireCondition(record(game.characters) && Object.keys(game.characters).length, "Missing character catalog");
	const released = new Map<string, string>();
	for (const [id, data] of Object.entries(game.characters)) {
		requireCondition(record(data) && data.id === id && typeof data.unreleased === "boolean" && typeof data.name === "string" && /^\d{4}(b\d+)?$/.test(id), `Invalid character: ${id}`);
		if (data.unreleased === false) released.set(id, data.name);
	}
	const characters: Record<string, ScoringProfile> = {};
	for (const [path, text] of sources) {
		if (!path.startsWith(CHARACTER_PREFIX) || !path.endsWith(".ts") || path.endsWith(".test.ts")) continue;
		const vars = variables(text, path);
		for (const value of vars.values()) {
			const node = unwrap(value);
			if (!ts.isObjectLiteralExpression(node) || !field(node, "id") || !field(node, "scoring")) continue;
			const id = literal(initializer(node, "id"), symbols);
			requireCondition(typeof id === "string", `Invalid character ID: ${path}`);
			if (!released.has(id)) continue;
			requireCondition(!characters[id], `Duplicate character: ${id}`);
			const scoring = scoringObject(node, vars);
			const stats = literal(initializer(scoring, "stats"), symbols);
			const parts = literal(initializer(scoring, "parts"), symbols);
			requireCondition(record(stats) && record(parts), `Invalid stats/parts: ${id}`);
			const weight: Record<string, number> = {};
			for (const [key, value] of Object.entries(stats)) {
				const type = STAT_TYPES[key];
				requireCondition(type && SUB_TYPES.includes(type) && typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1, `Invalid sub-stat ${id}/${key}`);
				weight[type] = value;
			}
			requireCondition(SUB_TYPES.every(s => Object.hasOwn(weight, s)), `Incomplete sub-stat weights: ${id}`);
			for (const key of ["HP", "ATK", "DEF"]) weight[STAT_TYPES[key]!] = Number((weight[STAT_TYPES[`${key}%`]!]! * flatScale[key]!).toFixed(8));
			const main: ScoringWeights["main"] = { "1": { HPDelta: 1 }, "2": { AttackDelta: 1 } };
			requireCondition(Object.keys(parts).length === 4, `Incomplete main-stat parts: ${id}`);
			for (const [part, slot] of Object.entries(PART_SLOTS)) {
				let list = (parts as Record<string, Literal>)[part];
				requireCondition(Array.isArray(list), `Missing part ${id}/${part}`);
				// Fribbels treats an empty preference list as accepting every legal main stat.
				if (!list.length) list = partsMain[part];
				requireCondition(Array.isArray(list) && list.length, `Empty part ${id}/${part}`);
				main[slot] = {};
				for (const stat of list) {
					const type = typeof stat === "string" ? STAT_TYPES[stat] : undefined;
					requireCondition(type && LEGAL_MAIN[slot]!.includes(type), `Invalid main stat ${id}/${part}/${stat}`);
					main[slot]![type] = 1;
				}
			}
			const weights = { main, weight, max: scoringMaximum(main, weight) };
			characters[id] = { name: released.get(id)!, sourceCharacterId: id, sourcePath: path, ...weights, contentHash: contentHash(weights) };
		}
	}
	for (const id of released.keys()) requireCondition(characters[id], `Missing released character scoring: ${id}`);
	// The bot's game IDs do not encode rebuffs. Default to the latest released form, retaining explicit form IDs too.
	for (const id of Object.keys(characters).filter(id => /b\d+$/.test(id)).sort((a, b) => Number(a.split("b")[1]) - Number(b.split("b")[1]))) {
		const base = id.split("b")[0]!;
		requireCondition(characters[base], `Missing base character: ${id}`);
		characters[base] = characters[id]!;
	}
	const snapshot: ScoringSnapshot = { schemaVersion: SCORING_SCHEMA, source: FRIBBELS_REPOSITORY, revision, updatedAt,
		contentHash: contentHash(characters), characters };
	validateScoringSnapshot(snapshot);
	return snapshot;
}

export function validateScoringSnapshot(value: unknown): asserts value is ScoringSnapshot {
	requireCondition(record(value) && value.schemaVersion === SCORING_SCHEMA && value.source === FRIBBELS_REPOSITORY && /^[a-f0-9]{40}$/.test(value.revision) && Number.isFinite(Date.parse(value.updatedAt)), "Invalid scoring snapshot metadata");
	requireCondition(record(value.characters) && Object.keys(value.characters).length, "Empty scoring snapshot");
	for (const [id, p] of Object.entries(value.characters)) {
		requireCondition(/^\d{4}(b\d+)?$/.test(id) && record(p) && typeof p.name === "string" && typeof p.sourceCharacterId === "string" && typeof p.sourcePath === "string" && p.sourcePath.startsWith(CHARACTER_PREFIX), `Invalid profile ${id}`);
		requireCondition(record(p.main) && record(p.weight) && Object.keys(p.main).length === 6 && Object.keys(p.weight).length === SUB_TYPES.length, `Incomplete profile ${id}`);
		for (const stat of SUB_TYPES) requireCondition(typeof p.weight[stat] === "number" && Number.isFinite(p.weight[stat]) && p.weight[stat] >= 0 && p.weight[stat] <= 1, `Invalid weight ${id}/${stat}`);
		for (const slot of Object.keys(LEGAL_MAIN)) {
			requireCondition(record(p.main[slot]) && Object.keys(p.main[slot]).length, `Empty main ${id}/${slot}`);
			for (const [stat, weight] of Object.entries(p.main[slot])) requireCondition(LEGAL_MAIN[slot]!.includes(stat) && weight === 1, `Invalid main ${id}/${slot}/${stat}`);
		}
		requireCondition(p.max > 0 && p.max === scoringMaximum(p.main, p.weight), `Invalid maximum: ${id}`);
		requireCondition(p.contentHash === contentHash({ main: p.main, weight: p.weight, max: p.max }), `Invalid profile hash: ${id}`);
	}
	requireCondition(value.contentHash === contentHash(value.characters), "Invalid snapshot hash");
}
