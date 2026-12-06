/** Option element id inside a CommandMenu listbox; the textarea points at it via aria-activedescendant. */
export const optionId = (menuId: string, index: number): string => `${menuId}-opt-${index}`;
