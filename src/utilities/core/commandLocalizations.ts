import { Converter } from "opencc-js";

const traditionalToSimplified = Converter({ from: "tw", to: "cn" });

type CommandNode = {
	name_localizations?: Record<string, string> | null;
	description_localizations?: Record<string, string> | null;
	options?: CommandNode[];
	choices?: CommandNode[];
	[key: string]: unknown;
};

function addSimplifiedLocalization(
	localizations?: Record<string, string> | null,
	defaultValue?: unknown
): Record<string, string> | null | undefined {
	const traditional =
		localizations?.["zh-TW"] ??
		(typeof defaultValue === "string" ? defaultValue : undefined);
	if (!traditional) return localizations;
	return {
		...(localizations ?? {}),
		"zh-TW": traditional,
		"zh-CN":
			localizations?.["zh-CN"] ?? traditionalToSimplified(traditional)
	};
}

/**
 * Discord command labels are selected by the Discord client locale, not by
 * `/locale`. Every Traditional Chinese label therefore gets an explicit
 * Simplified Chinese counterpart before registration.
 */
export function ensureCommandLocalizations<T extends CommandNode>(command: T): T {
	const visit = (node: CommandNode): void => {
		const names = addSimplifiedLocalization(
			node.name_localizations,
			node.name
		);
		const descriptions = addSimplifiedLocalization(
			node.description_localizations,
			node.description
		);
		if (names !== undefined) node.name_localizations = names;
		if (descriptions !== undefined)
			node.description_localizations = descriptions;
		for (const option of node.options ?? []) visit(option);
		for (const choice of node.choices ?? []) visit(choice);
	};

	visit(command);
	return command;
}
