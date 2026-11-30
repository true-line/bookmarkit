import { describe, expect, it, vi } from "vitest";
import { ERROR_CODES } from "../schema.js";
import {
  executeSavedViewsApply,
  executeSavedViewsDelete,
  executeSavedViewsList,
  executeSavedViewsSave,
} from "./viewsManage.js";

const VIEWS = [
  { id: "v1", name: "Work Top", filters: { minRating: 4 }, plan: [] },
  { id: "v2", name: "Unopened", filters: { neverOpened: true }, plan: [] },
];

const makeController = () => ({
  savedViews: {
    list: () => VIEWS,
    getActiveId: () => "v1",
    apply: vi.fn(),
    save: vi.fn((name) => Boolean(name && name !== "empty")),
    remove: vi.fn(),
  },
});

describe("views.manage tools (#395)", () => {
  it("lists saved views with active flag", () => {
    const res = executeSavedViewsList({}, makeController());
    expect(res.ok).toBe(true);
    expect(res.data.activeViewId).toBe("v1");
    expect(res.data.views[0].isActive).toBe(true);
    expect(res.data.views[1].isActive).toBe(false);
  });

  it("applies saved view by id or case-insensitive name", () => {
    const ctrl = makeController();
    expect(executeSavedViewsApply({}, ctrl).error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
    expect(executeSavedViewsApply({ name: "nope" }, ctrl).error.code).toBe(ERROR_CODES.NOT_FOUND);

    const res = executeSavedViewsApply({ name: "unopened" }, ctrl);
    expect(res).toEqual({ ok: true, data: { applied: { id: "v2", name: "Unopened" } } });
    expect(ctrl.savedViews.apply).toHaveBeenCalledWith(VIEWS[1]);
  });

  it("saves views and refuses empty views", () => {
    const ctrl = makeController();
    expect(executeSavedViewsSave({ name: "   " }, ctrl).error.code).toBe(
      ERROR_CODES.VALIDATION_ERROR
    );
    expect(executeSavedViewsSave({ name: "empty" }, ctrl).error.code).toBe(
      ERROR_CODES.VALIDATION_ERROR
    );

    const res = executeSavedViewsSave({ name: "My View" }, ctrl);
    expect(res).toEqual({ ok: true, data: { saved: true, name: "My View" } });
    expect(ctrl.savedViews.save).toHaveBeenCalledWith("My View", {});
  });

  it("deletes saved view by id or name", () => {
    const ctrl = makeController();
    expect(executeSavedViewsDelete({ id: "missing" }, ctrl).error.code).toBe(ERROR_CODES.NOT_FOUND);

    const res = executeSavedViewsDelete({ id: "v1" }, ctrl);
    expect(res).toEqual({ ok: true, data: { deleted: { id: "v1", name: "Work Top" } } });
    expect(ctrl.savedViews.remove).toHaveBeenCalledWith("v1");
  });
});
