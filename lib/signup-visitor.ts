/** A random id for this tab only, so opening and sending the form count as one person. */
export function signupVisitor() {
  try {
    const saved = sessionStorage.getItem("ps-signup");
    if (saved) return saved;
    const id = crypto.randomUUID();
    sessionStorage.setItem("ps-signup", id);
    return id;
  } catch { return undefined; }
}
