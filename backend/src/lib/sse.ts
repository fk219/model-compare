import type { Response } from "express"

/**
 * Small SSE channel with a heartbeat so proxies do not hold an idle POST open
 * forever. Event payloads are always JSON.
 */
export class SseChannel {
    private readonly response: Response
    private readonly heartbeat: ReturnType<typeof setInterval>
    private closed = false

    constructor(response: Response) {
        this.response = response

        response.status(200)
        response.setHeader("Content-Type", "text/event-stream; charset=utf-8")
        response.setHeader("Cache-Control", "no-cache, no-transform")
        response.setHeader("Connection", "keep-alive")
        response.setHeader("X-Accel-Buffering", "no")
        response.flushHeaders?.()

        this.heartbeat = setInterval(() => {
            if (!this.closed) response.write(": ping\n\n")
        }, 15_000)

        response.on("close", () => this.close())
    }

    send(event: string, data: unknown): void {
        if (this.closed) return
        this.response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    }

    close(): void {
        if (this.closed) return
        this.closed = true
        clearInterval(this.heartbeat)
        this.response.end()
    }

    get isClosed(): boolean {
        return this.closed
    }
}
