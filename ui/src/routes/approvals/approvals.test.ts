import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ApprovalsPage from "./+page.svelte";
import { fetchApi } from "$lib/api";
import { feedbackStore } from "$lib/ui-feedback.svelte";

vi.mock("$lib/api", () => ({
    fetchApi: vi.fn(),
    ApiError: class extends Error {
        code = "API_ERROR";
        remediation?: string;
    },
}));

vi.mock("$lib/ui-feedback.svelte", () => ({
    feedbackStore: {
        openConfirm: vi.fn(),
        pushToast: vi.fn(),
    },
}));

function buildTask(
    version: number,
    summary = "Initial generated summary.",
    overrides: Partial<{
        task: Record<string, unknown>;
        contentItem: Record<string, unknown>;
    }> = {},
) {
    return {
        task: {
            id: 44,
            contentItemId: 501,
            workflowTransitionId: 91,
            status: "pending",
            source: "author_submit",
            sourceEventId: null,
            assignee: null,
            assigneeActorId: null,
            assigneeActorType: null,
            assigneeActorSource: null,
            createdAt: "2026-04-02T10:00:00.000Z",
            updatedAt: "2026-04-02T10:00:00.000Z",
            ...(overrides.task ?? {}),
        },
        transition: {
            id: 91,
            workflowId: 12,
            fromState: "draft",
            toState: "in_review",
            requiredRoles: ["admin"],
        },
        workflow: {
            id: 12,
            name: "Proposal Review",
        },
        contentItem: {
            id: 501,
            contentTypeId: 10,
            data: JSON.stringify({
                title: "Implementation Proposal",
                summary,
            }),
            status: "in_review",
            version,
            createdAt: "2026-04-02T10:00:00.000Z",
            updatedAt: "2026-04-02T10:00:00.000Z",
            ...(overrides.contentItem ?? {}),
        },
        contentType: {
            id: 10,
            name: "Proposal Draft",
            slug: "proposal-draft",
        },
    };
}

describe("Approvals Page", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        const storage = new Map<string, string>();
        vi.stubGlobal("localStorage", {
            getItem: vi.fn((key: string) => storage.get(key) ?? null),
            setItem: vi.fn((key: string, value: string) => {
                storage.set(key, value);
            }),
            removeItem: vi.fn((key: string) => {
                storage.delete(key);
            }),
            clear: vi.fn(() => {
                storage.clear();
            }),
        });
    });

    function renderQueue() {
        const second = buildTask(3, "", {
            task: { id: 45, contentItemId: 502 },
            contentItem: { id: 502, data: JSON.stringify({ title: "Café launch" }) },
        });
        vi.mocked(fetchApi).mockImplementation(async (endpoint) => {
            if (endpoint === "/review-tasks") return { data: [buildTask(2), second] };
            return { data: [] };
        });
        render(ApprovalsPage);
    }

    it("searches only loaded reviews and never redirects a decision to a newly matched task", async () => {
        renderQueue();
        await screen.findByRole("heading", { name: "Implementation Proposal" });
        expect(screen.getAllByText("2 pending")).toHaveLength(1);
        const search = screen.getByRole("searchbox", { name: "Search pending reviews" });
        await fireEvent.input(search, { target: { value: "cafe" } });
        expect(screen.queryByText("Implementation Proposal")).toBeNull();
        await fireEvent.keyDown(window, { key: "a" });
        expect(feedbackStore.openConfirm).not.toHaveBeenCalled();
        await fireEvent.keyDown(window, { key: "j" });
        await screen.findByRole("heading", { name: "Café launch" });
        await fireEvent.input(search, { target: { value: "nonexistent" } });
        expect(screen.getByText("No matching reviews.")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
        await fireEvent.input(search, { target: { value: "#501" } });
        expect(screen.getByText("Implementation Proposal")).toBeTruthy();
        await fireEvent.input(search, { target: { value: "" } });
        expect(screen.getAllByRole("listitem")).toHaveLength(2);
        expect(vi.mocked(fetchApi).mock.calls.filter(([url]) => url === "/review-tasks")).toHaveLength(1);
    });

    it("keeps all matches in queue order for ties and restores the original order when cleared", async () => {
        const queue = Array.from({ length: 12 }, (_, i) => buildTask(2, "Editorial", {
            task: { id: 60 - i, contentItemId: 600 - i },
            contentItem: { id: 600 - i, data: JSON.stringify({ title: "Article " + i }) },
        }));
        vi.mocked(fetchApi).mockImplementation(async (endpoint) => ({
            data: endpoint === "/review-tasks" ? queue : [],
        }));
        render(ApprovalsPage);
        await screen.findByRole("heading", { name: "Article 0" });
        const search = screen.getByRole("searchbox", { name: "Search pending reviews" });
        const matches = () => screen.getAllByRole("button", { name: /^Review Article/ });
        await fireEvent.input(search, { target: { value: "article 11" } });
        expect(matches()[0].getAttribute("aria-label")).toContain("Article 11");
        for (const value of ["article", ""]) {
            await fireEvent.input(search, { target: { value } });
            expect(matches()).toHaveLength(12);
            expect(matches()[0].getAttribute("aria-label")).toContain("Article 0");
        }
    });

    it.each([
        ["Approve", "approved", "primary"],
        ["Reject", "rejected", "danger"],
    ])("confirms %s and submits only the selected task with its reason", async (label, decision, intent) => {
        renderQueue();
        await screen.findByRole("heading", { name: "Implementation Proposal" });
        await fireEvent.input(screen.getByLabelText("Decision Reason"), { target: { value: "  Editorial review  " } });
        await fireEvent.click(screen.getByRole("button", { name: label }));
        const [request] = vi.mocked(feedbackStore.openConfirm).mock.calls[0];
        expect(request).toMatchObject({ confirmLabel: label, confirmIntent: intent });
        expect(fetchApi).not.toHaveBeenCalledWith("/review-tasks/44/decide", expect.anything());
        await request.onConfirm();
        expect(fetchApi).toHaveBeenCalledWith("/review-tasks/44/decide", {
            method: "POST",
            body: JSON.stringify({ decision, reason: "Editorial review" }),
        });
        await screen.findByRole("heading", { name: "Café launch" });
        expect(screen.getByLabelText("Decision Reason")).toHaveProperty("value", "");
    });

    it("locks buttons and keyboard decisions while a revision is pending", async () => {
        renderQueue();
        await screen.findByRole("heading", { name: "Implementation Proposal" });
        let finish!: () => void;
        const pending = new Promise<void>((resolve) => { finish = resolve; });
        vi.mocked(fetchApi).mockImplementationOnce(async () => {
            await pending;
            throw new Error("Revision unavailable");
        });
        await fireEvent.input(screen.getByLabelText("Agent Revision Prompt"), { target: { value: "Shorten" } });
        await fireEvent.click(screen.getByRole("button", { name: "Revise" }));
        try {
            for (const name of ["Approve", "Reject"]) expect(screen.getByRole("button", { name })).toHaveProperty("disabled", true);
            await fireEvent.keyDown(window, { key: "r" });
            await fireEvent.keyDown(window, { key: "a" });
            expect(feedbackStore.openConfirm).not.toHaveBeenCalled();
        } finally {
            finish();
        }
        await waitFor(() => expect(screen.getByRole("button", { name: "Approve" })).toHaveProperty("disabled", false));
    });

    it("requests an agent revision and reloads the revised task", async () => {
        let queueLoads = 0;
        let commentLoads = 0;
        vi.mocked(fetchApi).mockImplementation(async (endpoint, options = {}) => {
            if (endpoint === "/review-tasks" && (!options.method || options.method === "GET")) {
                queueLoads += 1;
                return {
                    data: [
                        buildTask(
                            queueLoads === 1 ? 2 : 3,
                            queueLoads === 1
                                ? "Initial generated summary."
                                : "Updated generated summary with rollout assumptions.",
                        ),
                    ],
                };
            }

            if (endpoint === "/review-tasks/44/revise" && options.method === "POST") {
                return {
                    data: {
                        taskId: 44,
                        contentItemId: 501,
                        contentStatus: "in_review",
                        contentVersion: 3,
                        revisedAt: "2026-04-02T10:05:00.000Z",
                        strategy: "openai_structured_outputs_v1",
                        provider: {
                            type: "openai",
                            model: "gpt-4.1-mini",
                            responseId: "resp_123",
                        },
                    },
                };
            }

            if (endpoint === "/content-items/501/versions") {
                return {
                    data:
                        queueLoads === 1
                            ? [
                                  {
                                      id: 77,
                                      version: 1,
                                      data: JSON.stringify({
                                          title: "Implementation Proposal",
                                          summary: "Seed summary.",
                                      }),
                                      status: "in_review",
                                      createdAt: "2026-04-02T09:55:00.000Z",
                                  },
                              ]
                            : [
                                  {
                                      id: 78,
                                      version: 2,
                                      data: JSON.stringify({
                                          title: "Implementation Proposal",
                                          summary: "Initial generated summary.",
                                      }),
                                      status: "in_review",
                                      createdAt: "2026-04-02T10:00:00.000Z",
                                  },
                              ],
                };
            }

            if (endpoint === "/content-items/501/comments") {
                commentLoads += 1;
                return {
                    data:
                        commentLoads === 1
                            ? []
                            : [
                                  {
                                      id: 901,
                                      authorId: "supervisor:1",
                                      authorActorId: "supervisor:1",
                                      authorActorType: "supervisor",
                                      authorActorSource: "db",
                                      comment:
                                          "AI revision requested: Tighten the summary and make the rollout assumptions explicit.",
                                      createdAt: "2026-04-02T10:05:00.000Z",
                                  },
                              ],
                };
            }

            throw new Error(`Unexpected request: ${endpoint} ${options.method ?? "GET"}`);
        });

        render(ApprovalsPage);

        await screen.findByRole("heading", {
            name: "Implementation Proposal",
        });

        await fireEvent.input(screen.getByLabelText("Agent Revision Prompt"), {
            target: {
                value: "Tighten the summary and make the rollout assumptions explicit.",
            },
        });
        await fireEvent.click(
            screen.getByRole("button", { name: "Revise" }),
        );

        await waitFor(() => {
            expect(fetchApi).toHaveBeenCalledWith(
                "/review-tasks/44/revise",
                expect.objectContaining({
                    method: "POST",
                    body: JSON.stringify({
                        prompt:
                            "Tighten the summary and make the rollout assumptions explicit.",
                    }),
                }),
            );
        });

        await waitFor(() => {
            expect(screen.getAllByText("v3").length).toBeGreaterThan(0);
        });

        await screen.findByText("Last Revision Prompt");
        expect(
            screen.getAllByText(
                "Tighten the summary and make the rollout assumptions explicit.",
            ).length,
        ).toBeGreaterThan(0);
        expect(
            screen.getAllByText("Changes").length,
        ).toBeGreaterThan(0);
        expect(screen.getByText("summary")).toBeTruthy();
        expect(
            screen.getAllByText("Initial generated summary.").length,
        ).toBeGreaterThan(0);
        expect(
            screen.getAllByText(
                "Updated generated summary with rollout assumptions.",
            ).length,
        ).toBeGreaterThan(0);

        expect(feedbackStore.pushToast).toHaveBeenCalledWith(
            expect.objectContaining({
                severity: "success",
                title: "Draft revised",
            }),
        );
    });

    it("renders the linked client feedback context for external feedback tasks", async () => {
        vi.mocked(fetchApi).mockImplementation(async (endpoint, options = {}) => {
            if (endpoint === "/review-tasks" && (!options.method || options.method === "GET")) {
                return {
                    data: [
                        buildTask(3, "Updated generated summary with rollout assumptions.", {
                            task: {
                                source: "external_feedback",
                                sourceEventId: 19,
                            },
                        }),
                    ],
                };
            }

            if (endpoint === "/content-items/501/versions") {
                return {
                    data: [
                        {
                            id: 78,
                            version: 2,
                            data: JSON.stringify({
                                title: "Implementation Proposal",
                                summary: "Initial generated summary.",
                            }),
                            status: "in_review",
                            createdAt: "2026-04-02T10:00:00.000Z",
                        },
                    ],
                };
            }

            if (endpoint === "/content-items/501/comments") {
                return {
                    data: [
                        {
                            id: 901,
                            authorId: "proposal-contact:123",
                            authorActorId: "proposal-contact:123",
                            authorActorType: "external_requester",
                            authorActorSource: "proposal_portal",
                            comment:
                                "External feedback from Jane Smith (changes_requested)\n\nThe scope is close, but adjust rollout pacing.\n\nRequested agent prompt:\nRevise the proposal to phase onboarding over two sprints.",
                            createdAt: "2026-04-03T10:00:00.000Z",
                        },
                    ],
                };
            }

            if (endpoint === "/content-items/501/external-feedback") {
                return {
                    data: [
                        {
                            id: 19,
                            domainId: 1,
                            contentItemId: 501,
                            publishedVersion: 2,
                            decision: "changes_requested",
                            comment:
                                "The scope is close, but adjust rollout pacing.",
                            prompt:
                                "Revise the proposal to phase onboarding over two sprints.",
                            refinementMode: "agent_direct",
                            actorId: "proposal-contact:123",
                            actorType: "external_requester",
                            actorSource: "proposal_portal",
                            actorDisplayName: "Jane Smith",
                            actorEmail: "jane@client.com",
                            reviewTaskId: 44,
                            createdAt: "2026-04-03T10:00:00.000Z",
                        },
                    ],
                };
            }

            throw new Error(`Unexpected request: ${endpoint} ${options.method ?? "GET"}`);
        });

        render(ApprovalsPage);

        await screen.findByRole("heading", {
            name: "Implementation Proposal",
        });

        expect(screen.getAllByText("Client feedback").length).toBeGreaterThan(0);
        await screen.findByText("From Jane Smith");
        expect(screen.getAllByText("Changes Requested").length).toBeGreaterThan(0);
        expect(screen.getAllByText("Agent Direct").length).toBeGreaterThan(0);
        expect(
            screen.getAllByText(
                "The scope is close, but adjust rollout pacing.",
            ).length,
        ).toBeGreaterThan(0);
        expect(
            screen.getAllByText(
                "Revise the proposal to phase onboarding over two sprints.",
            ).length,
        ).toBeGreaterThan(0);
        // The timeline should show a Review Activity section
        expect(screen.getByText("Review Activity")).toBeTruthy();
        expect(fetchApi).toHaveBeenCalledWith(
            "/content-items/501/external-feedback",
        );
    });
});
