export const themes = [
  {id:"sand",name:"Песочно-коралловая",description:"Светлая, с песочным фоном и коралловым акцентом"},
  {id:"cyan",name:"Тёмная бирюзовая",description:"Почти чёрный фон и яркая бирюза"},
  {id:"lime",name:"Тёмная лаймовая",description:"Графитовый фон и лаймовый акцент"},
] as const;
export type Theme = typeof themes[number]["id"];
export const themeStorageKey = "travel-theme";
export const defaultTheme:Theme = "sand";
const storedThemes:Partial<Record<string,Theme>> = {
  warm:"sand", cool:"cyan", dark:"lime",
  ...Object.fromEntries(themes.map(({id})=>[id,id])),
};

export function validTheme(value:unknown):Theme {
  return typeof value==="string" && Object.hasOwn(storedThemes,value) ? storedThemes[value] ?? defaultTheme : defaultTheme;
}

// Runs before paint; only known IDs reach the DOM, never raw storage content.
export const themeBootstrap = `(()=>{const known=${JSON.stringify(storedThemes)};let theme=${JSON.stringify(defaultTheme)};try{const saved=localStorage.getItem(${JSON.stringify(themeStorageKey)});if(Object.hasOwn(known,saved))theme=known[saved];}catch{}document.documentElement.dataset.theme=theme;})();`;
