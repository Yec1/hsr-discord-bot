export interface ProfileSkillLike {
	id?: string;
	point_id?: string;
	type?: string;
	type_text?: string;
	remake?: string;
}

type ProfileSkillCategory =
	| "normal"
	| "bpskill"
	| "talent"
	| "ultra"
	| "memosprite"
	| "elation";

const CATEGORY_BY_TYPE: Record<string, ProfileSkillCategory> = {
	normal: "normal",
	bpskill: "bpskill",
	talent: "talent",
	ultra: "ultra",
	memospriteskill: "memosprite",
	"memosprite skill": "memosprite",
	elationskill: "elation",
	"elation skill": "elation",
	elationdamage: "elation"
};

const CATEGORY_BY_LABEL: Record<string, ProfileSkillCategory> = {
	普攻: "normal",
	普通攻擊: "normal",
	普通攻击: "normal",
	"basic atk": "normal",
	"basic attack": "normal",
	"normal attack": "normal",
	戰技: "bpskill",
	战技: "bpskill",
	skill: "bpskill",
	天賦: "talent",
	天赋: "talent",
	talent: "talent",
	大招: "ultra",
	終結技: "ultra",
	终结技: "ultra",
	ultimate: "ultra",
	憶靈技: "memosprite",
	忆灵技: "memosprite",
	"memosprite skill": "memosprite",
	歡愉技: "elation",
	欢愉技: "elation",
	"elation skill": "elation"
};

const DEFAULT_SKILL_SUFFIX: Record<ProfileSkillCategory, string> = {
	normal: "01",
	bpskill: "02",
	ultra: "03",
	talent: "04",
	memosprite: "01",
	elation: "20"
};

function normalizeSkillValue(value: string): string {
	return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function getProfileSkillCategory(
	skill: ProfileSkillLike
): ProfileSkillCategory | null {
	if (typeof skill.type === "string" && skill.type.trim()) {
		return CATEGORY_BY_TYPE[normalizeSkillValue(skill.type)] ?? null;
	}

	for (const label of [skill.type_text, skill.remake]) {
		if (typeof label !== "string") continue;
		const category = CATEGORY_BY_LABEL[normalizeSkillValue(label)];
		if (category) return category;
	}
	return null;
}

function defaultSkillScore(
	skill: ProfileSkillLike,
	category: ProfileSkillCategory
): number {
	const id = skill.id ?? skill.point_id;
	if (!id) return 1;
	return String(id).endsWith(DEFAULT_SKILL_SUFFIX[category]) ? 0 : 1;
}

export function isVisibleProfileSkill(skill: ProfileSkillLike): boolean {
	// An explicit resource type is authoritative. This prevents MazeNormal from
	// sneaking through merely because its translated label says "Normal Attack".
	return getProfileSkillCategory(skill) !== null;
}

export function filterVisibleProfileSkills<T extends ProfileSkillLike>(skills: T[]): T[] {
	const selected = new Map<
		ProfileSkillCategory,
		{ index: number; score: number }
	>();

	for (let index = 0; index < skills.length; index++) {
		const skill = skills[index];
		if (!skill) continue;
		const category = getProfileSkillCategory(skill);
		if (!category) continue;

		const score = defaultSkillScore(skill, category);
		const current = selected.get(category);
		if (!current || score < current.score) {
			selected.set(category, { index, score });
		}
	}

	return skills.filter((skill, index) => {
		const category = getProfileSkillCategory(skill);
		return category !== null && selected.get(category)?.index === index;
	});
}
