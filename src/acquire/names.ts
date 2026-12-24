const PACKAGE_NAME = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[A-Za-z0-9~-][A-Za-z0-9._~-]*$/;
const MOST_NAME_LENGTH = 214;

/** Whether the text can be the name of a package in the registry, and nothing else in a URL. */
export function isPackageName(text: string): boolean {
  return text.length <= MOST_NAME_LENGTH && PACKAGE_NAME.test(text);
}
