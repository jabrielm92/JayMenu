/** Touch screens (POS, tablets, phones): don't pop the on-screen keyboard by auto-focusing a field. */
export const isTouchScreen = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

/** For autoFocus on fields the user didn't ask to type into yet (search boxes in dialogs). */
export const focusUnlessTouch = () => !isTouchScreen();
