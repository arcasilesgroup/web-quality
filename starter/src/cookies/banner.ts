// The cookie banner's behavior: show until a valid choice exists, store Accept all or
// Only necessary for 12 months, open Configure with nothing ticked for a new visitor,
// and reopen from Cookie settings in the footer. The banner is server-rendered so a
// visitor without scripts still sees the text and links; optional content waits for a
// stored yes.
import { readCookieChoice, writeCookieChoice } from "./consent";

const banner = document.querySelector<HTMLElement>("[data-cookie-banner]");

if (banner !== null) {
  const cookieName = banner.dataset.cookieChoice ?? "cookie_choice";
  const months = Number(banner.dataset.cookieMonths ?? "12");
  const checkboxes = [...banner.querySelectorAll<HTMLInputElement>("[data-cookie-purpose]")];
  const purposeIds = checkboxes.map((checkbox) => checkbox.value);
  const panel = banner.querySelector<HTMLElement>("[data-cookie-panel]");
  const configureButton = banner.querySelector<HTMLButtonElement>('[data-cookie-action="configure"]');
  const saveButton = banner.querySelector<HTMLButtonElement>('[data-cookie-action="save"]');

  const validChoice = () => {
    const choice = readCookieChoice(cookieName);
    if (choice === null) return null;
    if (!purposeIds.every((id) => choice.known.includes(id))) return null;
    return choice;
  };

  const hide = (): void => {
    banner.hidden = true;
  };
  const show = (): void => {
    banner.hidden = false;
  };
  const closePanel = (): void => {
    if (panel !== null) panel.hidden = true;
    configureButton?.setAttribute("aria-expanded", "false");
  };
  const applyChoice = (accepted: readonly string[] | null): void => {
    for (const checkbox of checkboxes) checkbox.checked = accepted?.includes(checkbox.value) ?? false;
  };
  const openConfigure = (focus: boolean): void => {
    if (panel === null) return;
    panel.hidden = false;
    configureButton?.setAttribute("aria-expanded", "true");
    if (focus) (checkboxes[0] ?? saveButton)?.focus();
  };
  const choose = (accepted: readonly string[]): void => {
    writeCookieChoice(cookieName, accepted, purposeIds, months);
    hide();
    closePanel();
    window.dispatchEvent(new CustomEvent("cookie-choice", { detail: { accepted } }));
  };

  // A valid choice hides the banner on load. On a first visit it stays visible and its
  // checkboxes keep the markup's state, so a purpose that arrives ticked stays visible.
  const initial = validChoice();
  if (initial !== null) hide();

  banner.querySelector<HTMLButtonElement>('[data-cookie-action="accept"]')?.addEventListener("click", () => choose(purposeIds));
  banner.querySelector<HTMLButtonElement>('[data-cookie-action="necessary"]')?.addEventListener("click", () => choose([]));
  configureButton?.addEventListener("click", () => {
    const choice = validChoice();
    if (choice !== null) applyChoice(choice.accepted);
    openConfigure(true);
  });
  saveButton?.addEventListener("click", () => {
    choose(checkboxes.filter((checkbox) => checkbox.checked).map((checkbox) => checkbox.value));
  });
  banner.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && panel !== null && !panel.hidden) {
      closePanel();
      configureButton?.focus();
    }
  });

  for (const button of document.querySelectorAll<HTMLElement>("[data-cookie-settings]")) {
    button.addEventListener("click", () => {
      show();
      const choice = validChoice();
      if (choice !== null) applyChoice(choice.accepted);
      openConfigure(true);
    });
  }
}
