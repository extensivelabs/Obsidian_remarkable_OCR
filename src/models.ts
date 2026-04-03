import Anthropic from "@anthropic-ai/sdk";

export interface ModelOption {
	id: string;
	name: string;
	createdAt?: string;
}

export const FALLBACK_MODELS: ModelOption[] = [
	{ id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6" },
	{ id: "claude-haiku-4-5", name: "Claude Haiku 4.5" },
	{ id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5" },
];

export async function fetchAvailableModels(apiKey: string): Promise<ModelOption[]> {
	try {
		const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
		const latestModels = new Map<string, ModelOption>();

		for await (const model of client.models.list()) {
			if (!model.id.startsWith("claude-")) continue;

			const nextModel: ModelOption = {
				id: model.id,
				name: model.display_name,
				createdAt: model.created_at,
			};
			const currentModel = latestModels.get(model.display_name);

			if (!currentModel || shouldReplaceModel(currentModel, nextModel)) {
				latestModels.set(model.display_name, nextModel);
			}
		}

		const models = Array.from(latestModels.values())
			.sort((left, right) => {
				const byCreatedAt = (right.createdAt ?? "").localeCompare(
					left.createdAt ?? "",
				);
				if (byCreatedAt !== 0) return byCreatedAt;
				return left.name.localeCompare(right.name);
			})
			.map(({ id, name }) => ({ id, name }));

		return models.length > 0 ? models : FALLBACK_MODELS;
	} catch {
		return FALLBACK_MODELS;
	}
}

function shouldReplaceModel(current: ModelOption, next: ModelOption): boolean {
	if (isAliasModel(current.id) && !isAliasModel(next.id)) return false;
	if (!isAliasModel(current.id) && isAliasModel(next.id)) return true;
	return (next.createdAt ?? "").localeCompare(current.createdAt ?? "") > 0;
}

function isAliasModel(modelId: string): boolean {
	return !/-\d{8}$/.test(modelId);
}
