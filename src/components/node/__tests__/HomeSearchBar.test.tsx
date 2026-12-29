import { describe, expect, it } from "vitest";
import {
  isEditableKeyboardTarget,
  shouldFocusHomeSearch,
} from "../HomeSearchBar";

type ShortcutKeyEvent = Parameters<typeof shouldFocusHomeSearch>[0];

function makeEvent(overrides: Partial<ShortcutKeyEvent> = {}): ShortcutKeyEvent {
  return {
    key: "/",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    isComposing: false,
    defaultPrevented: false,
    ...overrides,
  };
}

function makeTarget(shape: Record<string, unknown>): EventTarget {
  return shape as unknown as EventTarget;
}

describe("isEditableKeyboardTarget", () => {
  it("INPUT / TEXTAREA / SELECT 及其大小写变体视为可编辑目标", () => {
    for (const tagName of [
      "INPUT",
      "input",
      "Input",
      "TEXTAREA",
      "textarea",
      "TextArea",
      "SELECT",
      "select",
      "Select",
    ]) {
      expect(isEditableKeyboardTarget(makeTarget({ tagName }))).toBe(true);
    }
  });

  it("contentEditable 为 true 的目标视为可编辑", () => {
    expect(isEditableKeyboardTarget(makeTarget({ isContentEditable: true }))).toBe(true);
    expect(
      isEditableKeyboardTarget(
        makeTarget({ tagName: "DIV", isContentEditable: true }),
      ),
    ).toBe(true);
  });

  it("普通元素、contentEditable 为 false 与 null 目标不视为可编辑", () => {
    expect(isEditableKeyboardTarget(null)).toBe(false);
    expect(isEditableKeyboardTarget(makeTarget({}))).toBe(false);
    expect(isEditableKeyboardTarget(makeTarget({ tagName: "DIV" }))).toBe(false);
    expect(isEditableKeyboardTarget(makeTarget({ tagName: "BUTTON" }))).toBe(false);
    expect(
      isEditableKeyboardTarget(
        makeTarget({ tagName: "DIV", isContentEditable: false }),
      ),
    ).toBe(false);
    expect(isEditableKeyboardTarget(makeTarget({ isContentEditable: false }))).toBe(false);
  });

  it("非字符串 tagName 不会误判为可编辑", () => {
    expect(isEditableKeyboardTarget(makeTarget({ tagName: 123 }))).toBe(false);
    expect(isEditableKeyboardTarget(makeTarget({ tagName: null }))).toBe(false);
  });
});

describe("shouldFocusHomeSearch", () => {
  it("无修饰键的 / 事件在 null 或非可编辑目标上被接受", () => {
    expect(shouldFocusHomeSearch(makeEvent(), null)).toBe(true);
    expect(shouldFocusHomeSearch(makeEvent(), makeTarget({}))).toBe(true);
    expect(
      shouldFocusHomeSearch(makeEvent(), makeTarget({ tagName: "BODY" })),
    ).toBe(true);
    expect(
      shouldFocusHomeSearch(
        makeEvent(),
        makeTarget({ tagName: "DIV", isContentEditable: false }),
      ),
    ).toBe(true);
  });

  it("按住 ctrl / meta / alt 时不触发", () => {
    expect(shouldFocusHomeSearch(makeEvent({ ctrlKey: true }), null)).toBe(false);
    expect(shouldFocusHomeSearch(makeEvent({ metaKey: true }), null)).toBe(false);
    expect(shouldFocusHomeSearch(makeEvent({ altKey: true }), null)).toBe(false);
  });

  it("输入法组合中或事件已被处理时不触发", () => {
    expect(shouldFocusHomeSearch(makeEvent({ isComposing: true }), null)).toBe(false);
    expect(
      shouldFocusHomeSearch(makeEvent({ defaultPrevented: true }), null),
    ).toBe(false);
  });

  it("按住 / 产生的自动重复 keydown 不再次抢焦点", () => {
    expect(shouldFocusHomeSearch(makeEvent({ repeat: true }), null)).toBe(false);
    expect(shouldFocusHomeSearch(makeEvent({ repeat: true }), makeTarget({}))).toBe(false);
    expect(shouldFocusHomeSearch(makeEvent({ repeat: false }), null)).toBe(true);
  });

  it("其他按键不触发", () => {
    for (const key of ["a", "A", "?", "Enter", "Escape", " ", "", "//"]) {
      expect(shouldFocusHomeSearch(makeEvent({ key }), null)).toBe(false);
    }
  });

  it("焦点位于输入控件或可编辑区域时不触发", () => {
    for (const target of [
      makeTarget({ tagName: "INPUT" }),
      makeTarget({ tagName: "input" }),
      makeTarget({ tagName: "TEXTAREA" }),
      makeTarget({ tagName: "textarea" }),
      makeTarget({ tagName: "SELECT" }),
      makeTarget({ tagName: "SELECT", isContentEditable: false }),
      makeTarget({ tagName: "DIV", isContentEditable: true }),
      makeTarget({ isContentEditable: true }),
    ]) {
      expect(shouldFocusHomeSearch(makeEvent(), target)).toBe(false);
    }
  });

  it("/ 位于可编辑目标时即使无修饰键也不触发，但其他按键本就不触发", () => {
    expect(
      shouldFocusHomeSearch(makeEvent(), makeTarget({ tagName: "input" })),
    ).toBe(false);
    expect(
      shouldFocusHomeSearch(makeEvent({ key: "a" }), makeTarget({})),
    ).toBe(false);
  });
});
