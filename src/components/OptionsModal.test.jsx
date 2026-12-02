import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import OptionsModal from "./OptionsModal.jsx";
import { LocaleProvider } from "../i18n/LocaleProvider.js";

// #293 branches on the sidebar-viewport hook, which reads matchMedia. jsdom
// has none — the hook would default to the sheet — so every suite pins the
// composition it means to exercise (the BookmarkForm convention). The
// historical suites below were written for the dialog and stay there; the
// narrow-sheet suite overrides in its own beforeEach.
const installViewport = (isWide) => {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    query,
    matches: isWide,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
};
const clearViewport = () => {
  delete window.matchMedia;
};

beforeEach(() => {
  installViewport(true);
});

afterEach(() => {
  clearViewport();
});

const { createLLM } = vi.hoisted(() => ({ createLLM: vi.fn() }));

// Only the network seam is faked; the real provider-readiness gate stays in the
// test, because that gate is what keeps a keyless hosted provider quiet.
vi.mock("../llm/index.js", async (importOriginal) => ({
  ...(await importOriginal()),
  createLLM,
}));

beforeEach(() => {
  createLLM.mockReset().mockImplementation(() => ({ listModels: async () => [] }));
});

const baseProps = {
  provider: "gemini",
  providerOptions: { apiKey: "" },
  onChange: () => {},
  onChangeOptions: () => {},
  currentTheme: "light",
  themes: {},
  onThemeChange: () => {},
  onThemeUpload: () => {},
  onClose: () => {},
};

describe("OptionsModal encryption UI (#29)", () => {
  it("renders through the unified design system's 2xl modal panel", () => {
    render(<OptionsModal {...baseProps} />);
    const panel = screen.getByRole("dialog");
    expect(panel).toHaveClass("ui-modal-panel");
    expect(panel).toHaveClass("ui-modal-panel--2xl");
  });

  it("enables encryption when the passphrase is valid and confirmed", async () => {
    const onEnableEncryption = vi.fn().mockResolvedValue(undefined);
    render(
      <OptionsModal
        {...baseProps}
        encryption={{ encrypted: false, locked: false }}
        onEnableEncryption={onEnableEncryption}
      />
    );
    fireEvent.change(screen.getByPlaceholderText("Passphrase (min 6 characters)"), {
      target: { value: "secret1" },
    });
    fireEvent.change(screen.getByPlaceholderText("Confirm passphrase"), {
      target: { value: "secret1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Encrypt API key" }));
    await waitFor(() => expect(onEnableEncryption).toHaveBeenCalledWith("secret1"));
  });

  it("rejects a mismatched passphrase without enabling", () => {
    const onEnableEncryption = vi.fn();
    render(
      <OptionsModal
        {...baseProps}
        encryption={{ encrypted: false, locked: false }}
        onEnableEncryption={onEnableEncryption}
      />
    );
    fireEvent.change(screen.getByPlaceholderText("Passphrase (min 6 characters)"), {
      target: { value: "secret1" },
    });
    fireEvent.change(screen.getByPlaceholderText("Confirm passphrase"), {
      target: { value: "secret2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Encrypt API key" }));
    expect(screen.getByText(/don't match/i)).toBeInTheDocument();
    expect(onEnableEncryption).not.toHaveBeenCalled();
  });

  it("rejects a too-short passphrase", () => {
    const onEnableEncryption = vi.fn();
    render(
      <OptionsModal
        {...baseProps}
        encryption={{ encrypted: false, locked: false }}
        onEnableEncryption={onEnableEncryption}
      />
    );
    fireEvent.change(screen.getByPlaceholderText("Passphrase (min 6 characters)"), {
      target: { value: "abc" },
    });
    fireEvent.change(screen.getByPlaceholderText("Confirm passphrase"), {
      target: { value: "abc" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Encrypt API key" }));
    expect(screen.getByText(/at least 6 characters/i)).toBeInTheDocument();
    expect(onEnableEncryption).not.toHaveBeenCalled();
  });

  it("shows an error when unlock fails, and disables the API key field while locked", async () => {
    const onUnlock = vi.fn().mockResolvedValue(false);
    render(
      <OptionsModal
        {...baseProps}
        encryption={{ encrypted: true, locked: true }}
        onUnlock={onUnlock}
      />
    );
    expect(screen.getByPlaceholderText(/Locked — unlock below/i)).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText("Passphrase"), { target: { value: "nope" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    await waitFor(() => expect(screen.getByText(/incorrect passphrase/i)).toBeInTheDocument());
    expect(onUnlock).toHaveBeenCalledWith("nope");
  });

  it("offers to remove encryption once unlocked", () => {
    const onDisableEncryption = vi.fn();
    render(
      <OptionsModal
        {...baseProps}
        encryption={{ encrypted: true, locked: false }}
        onDisableEncryption={onDisableEncryption}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove encryption" }));
    expect(onDisableEncryption).toHaveBeenCalled();
  });
});

describe("OptionsModal clear API key", () => {
  it("offers Clear for a stored key and empties it through the shared options path", () => {
    const onChangeOptions = vi.fn();
    render(
      <OptionsModal
        {...baseProps}
        providerOptions={{ apiKey: "sk-test" }}
        onChangeOptions={onChangeOptions}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear stored API key" }));
    expect(onChangeOptions).toHaveBeenCalledWith({ apiKey: "" }, "gemini");
  });

  it("hides Clear when no key is stored", () => {
    render(<OptionsModal {...baseProps} providerOptions={{ apiKey: "" }} />);
    expect(screen.queryByRole("button", { name: "Clear stored API key" })).not.toBeInTheDocument();
  });

  it("keeps Clear unavailable while the key is locked", () => {
    render(
      <OptionsModal
        {...baseProps}
        providerOptions={{ apiKey: "sk-test" }}
        encryption={{ encrypted: true, locked: true }}
      />
    );
    expect(screen.getByRole("button", { name: "Clear stored API key" })).toBeDisabled();
    expect(screen.getByPlaceholderText(/Locked — unlock below/i)).toBeDisabled();
  });

  it("clears the optional local-provider key the same way", () => {
    const onChangeOptions = vi.fn();
    render(
      <OptionsModal
        {...baseProps}
        provider="ollama"
        providerOptions={{ apiKey: "proxy-key" }}
        onChangeOptions={onChangeOptions}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear stored API key" }));
    expect(onChangeOptions).toHaveBeenCalledWith({ apiKey: "" }, "ollama");
  });
});

describe("OptionsModal effects preference", () => {
  it("stages the 3D effects toggle and commits it at Done", () => {
    const onEffectsChange = vi.fn();
    const onClose = vi.fn();
    render(
      <OptionsModal {...baseProps} effects onEffectsChange={onEffectsChange} onClose={onClose} />
    );

    const checkbox = screen.getByRole("checkbox", { name: /show 3d effects/i });
    expect(checkbox).toBeChecked();

    fireEvent.click(checkbox);
    // #293: the edit is staged — nothing writes until Done.
    expect(onEffectsChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onEffectsChange).toHaveBeenCalledWith(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("follows a persisted change that arrives while open when the toggle is untouched", () => {
    const onEffectsChange = vi.fn();
    const { rerender } = render(
      <OptionsModal {...baseProps} effects onEffectsChange={onEffectsChange} />
    );
    const checkbox = screen.getByRole("checkbox", { name: /show 3d effects/i });

    rerender(<OptionsModal {...baseProps} effects={false} onEffectsChange={onEffectsChange} />);
    expect(checkbox).not.toBeChecked();
    expect(onEffectsChange).not.toHaveBeenCalled();
  });
});

// #290: the appearance section gains the mockups' built-in theme entries, the
// Reduce motion override, and the chosen-file status span.
describe("OptionsModal appearance settings (#290)", () => {
  it("offers the built-in theme entries under the mockup labels, uploads after", () => {
    render(<OptionsModal {...baseProps} themes={{ default: {}, ocean: {} }} />);
    const labels = [...screen.getByLabelText("Theme").options].map((o) => o.textContent);
    expect(labels).toEqual([
      "System default",
      "Light (Alabaster)",
      "Dark (Slate)",
      "High Contrast",
      "ocean",
    ]);
  });

  it("stages theme picks and the Reduce motion override, committing both at Done", () => {
    const onThemeChange = vi.fn();
    const onReduceMotionChange = vi.fn();
    render(
      <OptionsModal
        {...baseProps}
        themes={{ default: {} }}
        onThemeChange={onThemeChange}
        onReduceMotionChange={onReduceMotionChange}
      />
    );

    fireEvent.change(screen.getByLabelText("Theme"), { target: { value: "system" } });
    const motion = screen.getByRole("checkbox", { name: /reduce motion/i });
    expect(motion).not.toBeChecked();
    fireEvent.click(motion);
    // #293: staged, not written.
    expect(onThemeChange).not.toHaveBeenCalled();
    expect(onReduceMotionChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onThemeChange).toHaveBeenCalledWith("system");
    expect(onReduceMotionChange).toHaveBeenCalledWith(true);
  });

  it("names the chosen theme file in a status span, No file chosen before", () => {
    const onThemeUpload = vi.fn();
    const { container } = render(
      <OptionsModal {...baseProps} themes={{ default: {} }} onThemeUpload={onThemeUpload} />
    );

    // Scoped to its text: the provider pill is a status region too (#352).
    const statusSpan = screen.getByText("No file chosen");
    expect(statusSpan).toHaveAttribute("role", "status");

    const input = container.querySelector('input[type="file"]');
    fireEvent.change(input, { target: { files: [new File(["{}"], "ocean.json")] } });
    expect(screen.getByText("ocean.json")).toHaveAttribute("role", "status");
    expect(onThemeUpload).toHaveBeenCalledTimes(1);
    expect(onThemeUpload.mock.calls[0][0].name).toBe("ocean.json");
  });

  // #292: the mockup's About, Privacy & Licensing section — version and
  // license beside the heading, and the two links as anchors to the targets
  // the extension is allowed to open.
  it("closes with an About, Privacy & Licensing section carrying version and links", () => {
    render(<OptionsModal {...baseProps} themes={{ default: {} }} />);

    expect(screen.getByRole("heading", { name: "About, Privacy & Licensing" })).toBeInTheDocument();
    expect(document.querySelector(".ui-url")).toHaveTextContent(/^v\d+\.\d+\.\d+ · MIT License$/);

    const privacy = screen.getByRole("link", { name: "Privacy Policy" });
    expect(privacy).toHaveAttribute(
      "href",
      "https://github.com/qwts/bookmarkit#privacy-and-storage"
    );
    const licenses = screen.getByRole("link", { name: "Open-Source Licenses" });
    expect(licenses).toHaveAttribute(
      "href",
      "https://github.com/qwts/bookmarkit/blob/main/THIRD-PARTY-NOTICES.md"
    );
    expect(licenses).toHaveClass("ui-button--secondary");
  });
});

// #291: the a11y sweep — the coarse-pointer 44px floor rides on the settings'
// checkbox rows: the label wraps the box, so the row is the touch target.
describe("OptionsModal accessibility sweep (#291)", () => {
  it("marks the settings checkbox rows as the coarse-pointer targets", () => {
    render(<OptionsModal {...baseProps} />);

    const rows = [...document.querySelectorAll(".ui-settings-row")];
    expect(rows).toHaveLength(4);
    expect(rows.every((row) => row.tagName === "LABEL")).toBe(true);
  });
});

// Local providers need no key, but a server behind an authenticating proxy may
// ask for one; the field is offered for both and stays optional.
describe("OptionsModal local provider API key (optional)", () => {
  it("stages an optional key for Ollama and commits it at Done", () => {
    const onChangeOptions = vi.fn();
    const onClose = vi.fn();
    render(
      <OptionsModal
        {...baseProps}
        provider="ollama"
        providerOptions={{}}
        onChangeOptions={onChangeOptions}
        onClose={onClose}
      />
    );

    fireEvent.change(screen.getByLabelText("API Key (optional)"), {
      target: { value: "proxy-key" },
    });
    // #293: staged, not written.
    expect(onChangeOptions).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onChangeOptions).toHaveBeenCalledWith({ apiKey: "proxy-key" }, "ollama");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("offers the same field for LM Studio and locks it with the session", () => {
    render(
      <OptionsModal
        {...baseProps}
        provider="lmstudio"
        providerOptions={{}}
        encryption={{ encrypted: true, locked: true }}
      />
    );

    const field = screen.getByLabelText("API Key (optional)");
    expect(field).toBeDisabled();
    expect(screen.getByPlaceholderText(/Locked — unlock below/i)).toBe(field);
  });
});

// The optional-key hint makes the two-column row's second cell taller than the
// first, and a grid's default stretch would grow the provider field's track
// with it — inflating the select and the gap under its label. jsdom cannot
// measure layout, so the test pins the alignment the row composes with.
describe("OptionsModal provider row alignment", () => {
  it("aligns the two-column provider row's fields to start", () => {
    render(<OptionsModal {...baseProps} provider="ollama" providerOptions={{}} />);

    const grid = document.querySelector(".ui-options-grid");
    expect(grid).not.toBeNull();
    expect(grid).toHaveClass("items-start");
  });
});

describe("OptionsModal model refresh gating", () => {
  it("sends no model request when a hosted provider has no key yet", async () => {
    render(<OptionsModal {...baseProps} />);
    await act(async () => {});
    expect(createLLM).not.toHaveBeenCalled();
    // No doomed request, so no error banner from one.
    expect(screen.queryByText(/Model list failed/i)).toBeNull();
  });

  it("ignores the Refresh button while a hosted provider has no key", async () => {
    render(<OptionsModal {...baseProps} />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh model list" }));
    await act(async () => {});
    expect(createLLM).not.toHaveBeenCalled();
  });

  // The positive paths go through the Refresh button, whose forceRefresh
  // bypasses the module-level models cache — earlier tests in this file warm
  // it, so a mount assertion here would be order-dependent, not informative.
  it("fetches once a hosted provider has a key", async () => {
    render(<OptionsModal {...baseProps} providerOptions={{ apiKey: "sk-test" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh model list" }));
    await waitFor(() =>
      expect(createLLM).toHaveBeenCalledWith("gemini", {
        apiKey: "sk-test",
        model: "",
        baseUrl: undefined,
      })
    );
  });

  it("still lists models keylessly for a local server", async () => {
    render(<OptionsModal {...baseProps} provider="ollama" providerOptions={{}} />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh model list" }));
    await waitFor(() =>
      expect(createLLM).toHaveBeenCalledWith("ollama", {
        apiKey: "",
        model: "",
        baseUrl: undefined,
      })
    );
  });
});

// #366: the model hint's two readings. Before any ask has gone out — a hosted
// provider without a key — the hint must not claim the endpoint answered; the
// failure sentence is earned by an ask concluded for exactly the staged
// options that came back empty (the fake endpoint below answers exactly that).
describe("OptionsModal model hint: idle vs. missed (#366)", () => {
  it("reads the idle instruction while nothing has asked the endpoint yet", () => {
    render(<OptionsModal {...baseProps} />);

    expect(
      screen.getByText("Enter your API key, then Refresh — or type the model id.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/The endpoint returned no models/)).toBeNull();
  });

  it("reads the miss once an ask concluded for the staged options", async () => {
    render(<OptionsModal {...baseProps} providerOptions={{ apiKey: "sk-test" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh model list" }));
    await waitFor(() =>
      expect(createLLM).toHaveBeenCalledWith("gemini", {
        apiKey: "sk-test",
        model: "",
        baseUrl: undefined,
      })
    );

    expect(screen.getByText(/The endpoint returned no models/)).toBeInTheDocument();
    expect(screen.queryByText(/^Enter your API key/)).toBeNull();
  });
});

// #298: the interface-language select. Rendered under the real
// LocaleProvider — the same provider the app and popup roots mount — so the
// select drives the actual persistence and the document's dir stamping.
describe("OptionsModal interface language (#298)", () => {
  let languageSelect;

  beforeEach(() => {
    localStorage.removeItem("bm_locale");
  });

  afterEach(() => {
    document.documentElement.removeAttribute("dir");
    document.documentElement.removeAttribute("lang");
    localStorage.removeItem("bm_locale");
  });

  const renderWithOptions = () => {
    render(
      <LocaleProvider>
        <OptionsModal {...baseProps} />
      </LocaleProvider>
    );
    languageSelect = screen.getByLabelText("Interface Language");
  };

  it("renders the select in the Appearance section with System default first", () => {
    renderWithOptions();
    expect(languageSelect).toBeInTheDocument();
    const labels = [...languageSelect.options].map((option) => option.textContent);
    expect(labels).toEqual(["System default", "English (LTR)"]);
    expect(languageSelect).toHaveValue("system");
  });

  it("stages an explicit choice and persists it at Done", () => {
    renderWithOptions();
    fireEvent.change(languageSelect, { target: { value: "en" } });
    // #293: staged — the select shows it, storage does not, until Done.
    expect(languageSelect).toHaveValue("en");
    expect(localStorage.getItem("bm_locale")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(localStorage.getItem("bm_locale")).toBe("en");
  });

  it("follows the late-loading stored choice and persists the return to system at Done", async () => {
    localStorage.setItem("bm_locale", "en");
    renderWithOptions();
    // The stored choice loads one tick after mount; the untouched select
    // follows it (#293's untouched-key tracking).
    const select = screen.getByLabelText("Interface Language");
    await waitFor(() => expect(select).toHaveValue("en"));

    fireEvent.change(select, { target: { value: "system" } });
    expect(localStorage.getItem("bm_locale")).toBe("en");

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(localStorage.getItem("bm_locale")).toBe("system");
  });
});

// #293: the decided save model — settings draft until Done. Edits stage
// without writing; Done commits the whole draft through the same write path
// as before and closes; Reset puts the dialog back the way it found it;
// every other exit discards.
describe("OptionsModal draft save model (#293)", () => {
  const renderDraft = (overrides = {}) => {
    const props = {
      ...baseProps,
      onChange: vi.fn(),
      onChangeOptions: vi.fn(),
      onThemeChange: vi.fn(),
      onReduceMotionChange: vi.fn(),
      onEffectsChange: vi.fn(),
      onRemoteFaviconsChange: vi.fn(),
      onWebMcpEnabledChange: vi.fn(),
      onClose: vi.fn(),
      ...overrides,
    };
    render(<OptionsModal {...props} />);
    return props;
  };

  // #352: staging a provider switch now probes the staged options at once,
  // so the edit helper flushes the probe's conclusion inside act.
  const editEverything = async () => {
    fireEvent.change(screen.getByLabelText("LLM Provider"), { target: { value: "openai" } });
    fireEvent.change(screen.getByLabelText("API Key"), { target: { value: "sk-new" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /show 3d effects/i }));
    fireEvent.click(screen.getByRole("checkbox", { name: /reduce motion/i }));
    await act(async () => {});
  };

  it("stages every edit without writing any of it", async () => {
    const props = renderDraft();
    await editEverything();
    expect(props.onChange).not.toHaveBeenCalled();
    expect(props.onChangeOptions).not.toHaveBeenCalled();
    expect(props.onThemeChange).not.toHaveBeenCalled();
    expect(props.onReduceMotionChange).not.toHaveBeenCalled();
    expect(props.onEffectsChange).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("commits the whole draft through the write path at Done, then closes", async () => {
    const props = renderDraft();
    await editEverything();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(props.onChange).toHaveBeenCalledWith("openai");
    expect(props.onChangeOptions).toHaveBeenCalledWith({ apiKey: "sk-new" }, "openai");
    expect(props.onEffectsChange).toHaveBeenCalledWith(false);
    expect(props.onReduceMotionChange).toHaveBeenCalledWith(true);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("Reset puts the dialog back the way it found it, and Done then writes that", async () => {
    const props = renderDraft({ providerOptions: { apiKey: "sk-stored" } });
    await editEverything();
    fireEvent.click(screen.getByRole("button", { name: "Revert unsaved setting changes" }));
    expect(screen.getByLabelText("LLM Provider")).toHaveValue("gemini");
    expect(screen.getByLabelText("API Key")).toHaveValue("sk-stored");
    expect(screen.getByRole("checkbox", { name: /show 3d effects/i })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /reduce motion/i })).not.toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(props.onChange).toHaveBeenCalledWith("gemini");
    expect(props.onChangeOptions).toHaveBeenCalledWith({ apiKey: "sk-stored" }, "gemini");
    expect(props.onEffectsChange).toHaveBeenCalledWith(true);
    expect(props.onReduceMotionChange).toHaveBeenCalledWith(false);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("Escape discards the draft and closes", async () => {
    const props = renderDraft();
    await editEverything();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(props.onChange).not.toHaveBeenCalled();
    expect(props.onChangeOptions).not.toHaveBeenCalled();
  });

  // Switching providers stages a switch, not just a label: the staged
  // options become the chosen provider's stored ones, and Done commits the
  // patch under that provider — in one breath with the switch itself.
  it("seeds the staged options from the chosen provider and commits under it", async () => {
    const props = renderDraft({
      allProviderOptions: {
        gemini: { apiKey: "sk-gemini", model: "gemini-pro" },
        openai: { apiKey: "sk-openai-stored", model: "gpt-4o" },
      },
    });
    fireEvent.change(screen.getByLabelText("LLM Provider"), { target: { value: "openai" } });
    // #352: the staged switch probes the staged options at once — flush its
    // conclusion inside act.
    await act(async () => {});
    // The key field reads the newly chosen provider's stored key, not the
    // one the dialog opened with.
    expect(screen.getByLabelText("API Key")).toHaveValue("sk-openai-stored");

    fireEvent.change(screen.getByLabelText("API Key"), { target: { value: "sk-new-oai" } });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(props.onChange).toHaveBeenCalledWith("openai");
    expect(props.onChangeOptions).toHaveBeenCalledWith(
      { apiKey: "sk-new-oai", model: "gpt-4o" },
      "openai"
    );
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("does not resurrect a cleared key at Reset and Done", () => {
    const onChange = vi.fn();
    const onChangeOptions = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(
      <OptionsModal
        {...baseProps}
        providerOptions={{ apiKey: "sk-test" }}
        onChange={onChange}
        onChangeOptions={onChangeOptions}
        onClose={onClose}
      />
    );
    // Clear persists immediately (#293), so the parent's state moves too —
    // as the real wiring's would.
    fireEvent.click(screen.getByRole("button", { name: "Clear stored API key" }));
    expect(onChangeOptions).toHaveBeenCalledWith({ apiKey: "" }, "gemini");
    rerender(
      <OptionsModal
        {...baseProps}
        providerOptions={{ apiKey: "" }}
        onChange={onChange}
        onChangeOptions={onChangeOptions}
        onClose={onClose}
      />
    );

    // The staged bag is dirty by then, so the prop update cannot reach the
    // at-open snapshot — Clear updates it itself, and Reset must restore
    // the cleared state, not the key the dialog opened with.
    fireEvent.click(screen.getByRole("button", { name: "Revert unsaved setting changes" }));
    expect(screen.getByLabelText("API Key")).toHaveValue("");

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onChangeOptions).toHaveBeenLastCalledWith({ apiKey: "" }, "gemini");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("names the save model in the dialog footer — changes apply at Done", () => {
    renderDraft();
    expect(screen.getByText("Changes apply when you choose Done.")).toBeInTheDocument();
  });
});

// #293: below `lg` the dialog is the mockup's full-page sheet — the back
// bar, the same body full width, and the sticky Reset/Done footer. Still a
// dialog to the keyboard, and every route out but Done discards the draft.
describe("OptionsModal narrow sheet (#293)", () => {
  beforeEach(() => {
    installViewport(false);
  });

  const renderSheet = (overrides = {}) => {
    const props = {
      ...baseProps,
      onChange: vi.fn(),
      onChangeOptions: vi.fn(),
      onEffectsChange: vi.fn(),
      onClose: vi.fn(),
      ...overrides,
    };
    render(<OptionsModal {...props} />);
    return props;
  };

  it("is the full-page sheet twin with the back bar and the sticky footer", () => {
    renderSheet();
    const sheet = screen.getByRole("dialog");
    expect(sheet).toHaveClass("ui-sheet");
    expect(sheet).toHaveClass("ui-sheet--options");
    expect(screen.getByRole("button", { name: "Back to bookmarks" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Options" })).toBeInTheDocument();
    expect(screen.getByText("Local-first configuration")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Revert unsaved setting changes" })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
  });

  it("the back arrow closes with the draft discarded", () => {
    const props = renderSheet();
    fireEvent.change(screen.getByLabelText("API Key"), { target: { value: "sk-new" } });
    fireEvent.click(screen.getByRole("button", { name: "Back to bookmarks" }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(props.onChangeOptions).not.toHaveBeenCalled();
  });

  it("Escape closes with the draft discarded", () => {
    const props = renderSheet();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(props.onChangeOptions).not.toHaveBeenCalled();
  });

  it("Done in the sticky footer still commits", () => {
    const props = renderSheet();
    fireEvent.click(screen.getByRole("checkbox", { name: /show 3d effects/i }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(props.onEffectsChange).toHaveBeenCalledWith(false);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});

// #349: the status pill reads the asks' own readiness rule, not the raw
// provider name — an unset provider cannot claim to be active. #352: and the
// rule is enforced by the modal's own discovery probe — a provider the
// endpoint never confirmed (refused key, dead local server, half-finished
// configuration) cannot claim to be active either. The probe is the same
// listModels call that fills the picker, faked here through createLLM.
describe("OptionsModal active-provider pill (#349)", () => {
  it("says none while no provider is configured", () => {
    render(<OptionsModal {...baseProps} providerOptions={{}} />);
    expect(screen.getByText("No active provider")).toBeInTheDocument();
    expect(screen.queryByText(/Active:/)).not.toBeInTheDocument();
  });

  it("withholds active until a model is chosen too — a key alone cannot serve", async () => {
    render(<OptionsModal {...baseProps} providerOptions={{ apiKey: "sk-live" }} />);
    await act(async () => {});
    expect(screen.getByText("No active provider")).toBeInTheDocument();
    expect(screen.queryByText(/Active:/)).not.toBeInTheDocument();
  });

  it("honors build-time options when nothing is stored yet", async () => {
    // The asks merge build-time defaults through resolveProviderOptions; the
    // pill verifies the merged effective options, not the bare stored bag.
    globalThis.__llm_options__ = { apiKey: "sk-build", model: "gemini-build" };
    try {
      render(<OptionsModal {...baseProps} providerOptions={{}} />);
      await act(async () => {});
      expect(screen.getByText("Active: gemini / gemini-build")).toBeInTheDocument();
    } finally {
      delete globalThis.__llm_options__;
    }
  });

  it("reads checking while the probe is still concluding", async () => {
    let resolveProbe;
    createLLM.mockImplementation(() => ({
      listModels: () =>
        new Promise((resolve) => {
          resolveProbe = resolve;
        }),
    }));
    render(
      <OptionsModal
        {...baseProps}
        providerOptions={{ apiKey: "sk-checking", model: "gemini-pro" }}
      />
    );
    expect(screen.getByText("Checking provider…")).toBeInTheDocument();

    await act(async () => {
      resolveProbe([]);
    });
    expect(screen.getByText("Active: gemini / gemini-pro")).toBeInTheDocument();
    expect(screen.queryByText("Checking provider…")).toBeNull();
  });

  it("reads the provider and model once the probe concludes for them", async () => {
    render(
      <OptionsModal {...baseProps} providerOptions={{ apiKey: "sk-live", model: "gemini-pro" }} />
    );
    await act(async () => {});
    expect(screen.getByText("Active: gemini / gemini-pro")).toBeInTheDocument();
    expect(screen.queryByText("Checking provider…")).toBeNull();
  });

  it("reads unavailable when the endpoint refuses the probe", async () => {
    createLLM.mockImplementation(() => ({
      listModels: async () => {
        throw new Error("Model list failed with status 401");
      },
    }));
    render(
      <OptionsModal
        {...baseProps}
        providerOptions={{ apiKey: "sk-refused", model: "gemini-pro" }}
      />
    );
    await act(async () => {});
    expect(screen.getByText("Provider unavailable")).toBeInTheDocument();
    expect(screen.queryByText(/Active:/)).not.toBeInTheDocument();
    expect(screen.queryByText("Checking provider…")).toBeNull();
  });

  // The reported bug: toggling a local provider with nothing behind it — no
  // model, and a server that was never reached — must not read as active.
  it("reads a toggled-but-unconfigured local provider as none", async () => {
    render(<OptionsModal {...baseProps} provider="ollama" providerOptions={{}} />);
    await act(async () => {});
    expect(screen.getByText("No active provider")).toBeInTheDocument();
    expect(screen.queryByText(/Active:/)).not.toBeInTheDocument();
  });

  it("reads a local provider whose server is unreachable as unavailable", async () => {
    createLLM.mockImplementation(() => ({
      listModels: async () => {
        throw new Error("Failed to fetch");
      },
    }));
    // A base URL of its own keeps this probe out of the module-level cache
    // the keyless mount probe above may have warmed.
    render(
      <OptionsModal
        {...baseProps}
        provider="ollama"
        providerOptions={{ model: "llama3", baseUrl: "http://localhost:9999" }}
      />
    );
    await act(async () => {});
    expect(screen.getByText("Provider unavailable")).toBeInTheDocument();
    expect(screen.queryByText(/Active:/)).not.toBeInTheDocument();
  });

  it("follows the draft as the key and model are typed, before Done", async () => {
    render(<OptionsModal {...baseProps} providerOptions={{}} />);
    expect(screen.getByText("No active provider")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("API Key"), { target: { value: "sk-new" } });
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "gemini-pro" } });
    // The probe waits for the debounced key; the pill waits for the probe.
    // Awaiting inside act keeps the debounce's updates covered.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 700));
    });
    expect(screen.getByText("Active: gemini / gemini-pro")).toBeInTheDocument();
  });

  it("reads a locked session as locked, never as active — even with staged credentials", () => {
    // The search gate's locked pass-through exists to reach the unlock
    // prompt; it is not evidence (the blob may hold no key, or another
    // provider's). Until the unlock says otherwise, the pill says locked,
    // and its dot stays neutral with it.
    render(
      <OptionsModal
        {...baseProps}
        providerOptions={{ apiKey: "sk-live" }}
        encryption={{ encrypted: true, locked: true }}
      />
    );
    expect(screen.getByText("Provider locked — unlock to use")).toBeInTheDocument();
    expect(screen.queryByText(/Active:/)).not.toBeInTheDocument();
    const pill = screen.getByText("Provider locked — unlock to use").closest(".ui-pill");
    expect(pill.querySelector('span[aria-hidden="true"]').style.background).toBe(
      "var(--ui-on-surface-variant)"
    );
  });
});

describe("OptionsModal decomposed Agents & WebMCP integration (#400)", () => {
  it("stages defaultAgentId with Reset & Done without breaking the settings draft", () => {
    const onDefaultAgentIdChange = vi.fn();
    render(
      <OptionsModal
        {...baseProps}
        defaultAgentId="assistant"
        onDefaultAgentIdChange={onDefaultAgentIdChange}
      />
    );

    const agentSelect = screen.getByLabelText("Default Spotlight agent");
    fireEvent.change(agentSelect, { target: { value: "librarian" } });
    expect(onDefaultAgentIdChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Revert unsaved setting changes" }));
    expect(agentSelect).toHaveValue("assistant");

    fireEvent.change(agentSelect, { target: { value: "researcher" } });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onDefaultAgentIdChange).toHaveBeenCalledWith("researcher");
  });

  it("opens AgentEditorModal and WebMcpConfigModal without stacking dialogs or dropping unsaved Options edits", () => {
    const onSaveAgentProfile = vi.fn();
    const onUpdateWebMcpConfig = vi.fn();
    const onChangeTheme = vi.fn();

    render(
      <OptionsModal
        {...baseProps}
        onThemeChange={onChangeTheme}
        webMcpAvailable
        webMcpEnabled
        webMcpRegisteredCount={6}
        onSaveAgentProfile={onSaveAgentProfile}
        onUpdateWebMcpConfig={onUpdateWebMcpConfig}
      />
    );

    fireEvent.change(screen.getByLabelText("Theme"), { target: { value: "dark" } });

    // Open AgentEditorModal in place of OptionsModal (only 1 dialog live at a time)
    fireEvent.click(screen.getByRole("button", { name: "Edit Assistant" }));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: "Edit Assistant" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save Agent" }));
    expect(onSaveAgentProfile).toHaveBeenCalled();

    // Options draft (Theme = dark) survives and focus restores to the trigger button
    expect(screen.getByLabelText("Theme")).toHaveValue("dark");
    expect(screen.getByRole("button", { name: "Edit Assistant" })).toHaveFocus();

    // Open WebMcpConfigModal in place of OptionsModal
    fireEvent.click(screen.getByRole("button", { name: "Configure WebMCP Tools…" }));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: "WebMCP Browser Agent Tools" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save WebMCP Settings" }));
    expect(onUpdateWebMcpConfig).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Configure WebMCP Tools…" })).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onChangeTheme).toHaveBeenCalledWith("dark");
  });

  it("restores focus and re-arms the narrow Options sheet trap after closing a sub-sheet", () => {
    installViewport(false);
    render(
      <OptionsModal
        {...baseProps}
        webMcpAvailable
        webMcpEnabled
        webMcpRegisteredCount={6}
        onUpdateWebMcpConfig={vi.fn()}
      />
    );

    const configureBtn = screen.getByRole("button", { name: "Configure WebMCP Tools…" });
    fireEvent.click(configureBtn);
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("dialog")).toHaveClass("ui-sheet");

    fireEvent.click(screen.getByRole("button", { name: "Back to Options" }));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Configure WebMCP Tools…" })).toHaveFocus();

    // Tabbing from the last focusable button wraps to the first control inside the re-armed sheet
    const sheet = screen.getByRole("dialog");
    const doneBtn = screen.getByRole("button", { name: "Done" });
    doneBtn.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(sheet.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(doneBtn);
  });

  it("withholds agent & WebMCP config edits until persisted agentConfigLoaded hydrates", () => {
    const onDefaultAgentIdChange = vi.fn();
    const { rerender } = render(
      <OptionsModal
        {...baseProps}
        agentConfigLoaded={false}
        defaultAgentId="assistant"
        onDefaultAgentIdChange={onDefaultAgentIdChange}
        webMcpAvailable
        webMcpEnabled
      />
    );

    expect(screen.getByLabelText("Default Spotlight agent")).toBeDisabled();
    expect(screen.getByRole("button", { name: "New Agent" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Edit Assistant" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Configure WebMCP Tools…" })).toBeDisabled();

    // Done while unloaded does not clobber persisted agent config
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onDefaultAgentIdChange).not.toHaveBeenCalled();

    rerender(
      <OptionsModal
        {...baseProps}
        agentConfigLoaded
        defaultAgentId="librarian"
        onDefaultAgentIdChange={onDefaultAgentIdChange}
        webMcpAvailable
        webMcpEnabled
      />
    );
    expect(screen.getByLabelText("Default Spotlight agent")).toBeEnabled();
    expect(screen.getByLabelText("Default Spotlight agent")).toHaveValue("librarian");
    expect(screen.getByRole("button", { name: "Configure WebMCP Tools…" })).toBeEnabled();
  });
});
