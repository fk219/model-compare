import type { ArenaModel } from "./models.js"
import type { JudgeResult } from "./judge.js"

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export const mockAnswer = (model: ArenaModel, prompt: string, corner: "a" | "b"): string => {
    const stance =
        corner === "a"
            ? "Start with the constraint that matters most, then choose the smallest design that satisfies it."
            : "Name the trade-off explicitly, then pick the option with the cheapest reversal."

    return [
        `[mock ${model.label}] ${prompt}`,
        "",
        stance,
        "A concrete pass would list the inputs, the failure mode, and one measurement that proves the change worked.",
    ].join("\n")
}

export const mockVerdict = (prompt: string): JudgeResult => {
    const bonus = prompt.length % 3
    const first = Math.min(10, 7 + bonus)
    const second = Math.max(0, 6 + bonus)

    return {
        solution_1_score: first,
        solution_2_score: second,
        solution_1_feedback: "The first answer is more specific and names a measurable check.",
        solution_2_feedback: "The second answer is reasonable but leaves the failure mode implicit.",
        winner: first > second ? "solution_1" : second > first ? "solution_2" : "tie",
    }
}

export const streamMockAnswer = async (
    model: ArenaModel,
    prompt: string,
    corner: "a" | "b",
    onChunk: (text: string) => void,
): Promise<string> => {
    const text = mockAnswer(model, prompt, corner)
    const size = 24
    const delay = Number(process.env.ARENA_MOCK_DELAY_MS ?? 90)

    for (let index = 0; index < text.length; index += size) {
        await sleep(Number.isFinite(delay) ? Math.max(0, delay) : 90)
        onChunk(text.slice(index, index + size))
    }

    return text
}

export const mockDelay = (ms: number) => sleep(ms)
