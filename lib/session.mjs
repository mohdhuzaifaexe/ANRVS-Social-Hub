export function sessionOptions(protocol) {
  return {
    sameSite: /** @type {const} */ ("strict"),
    httpOnly: true,
    secure: protocol === "https:",
    path: "/",
    maxAge: 12 * 60 * 60,
  };
}
