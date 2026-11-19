import { ensureCommandLocalizations } from "@/utilities/core/commandLocalizations";

describe("slash command localization completion", () => {
	it("adds zh-CN metadata recursively without replacing explicit values", () => {
		const command: any = ensureCommandLocalizations({
			name: "profile",
			name_localizations: { "zh-TW": "個人簡介" },
			description_localizations: { "zh-TW": "查詢玩家資料" },
			options: [{
				name_localizations: { "zh-TW": "角色" },
				description_localizations: { "zh-TW": "選擇角色", "zh-CN": "指定简体" },
				choices: [{ name_localizations: { "zh-TW": "開啟" } }]
			}]
		});

		expect(command.name_localizations?.["zh-CN"]).toBe("个人简介");
		expect(command.description_localizations?.["zh-CN"]).toBe("查询玩家资料");
		expect(command.options?.[0]?.name_localizations?.["zh-CN"]).toBe("角色");
		expect(command.options?.[0]?.description_localizations?.["zh-CN"]).toBe("指定简体");
		expect(command.options?.[0]?.choices?.[0]?.name_localizations?.["zh-CN"]).toBe("开启");
	});

	it("adds complete metadata even when a platform field has no translation", () => {
		const command: any = ensureCommandLocalizations({
			name: "news",
			description: "Latest news",
			options: [{ name: "account", description: "Account index" }]
		});
		for (const node of [command, command.options[0]]) {
			expect(node.name_localizations).toMatchObject({
				"zh-TW": node.name,
				"zh-CN": node.name
			});
			expect(node.description_localizations).toMatchObject({
				"zh-TW": node.description,
				"zh-CN": node.description
			});
		}
	});
});
