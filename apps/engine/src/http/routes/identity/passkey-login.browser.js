const form = document.querySelector("#local-password-login");
const button = document.querySelector("#passkey-login");
const error = document.querySelector("#passkey-error");
button?.addEventListener("click", async () => {
  const data = new FormData(form);
  const body = {
    tenant_slug: data.get("tenant_slug"),
    email: data.get("email"),
    login_state: data.get("login_state"),
  };
  try {
    const start = await fetch("/v1/identity/login/passkey/options", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!start.ok) throw new Error();
    const issued = await start.json();
    const credential = await navigator.credentials.get({
      publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(issued.options),
    });
    if (!(credential instanceof PublicKeyCredential)) throw new Error();
    const finish = await fetch("/v1/identity/login/passkey/verify", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ challenge_id: issued.challenge_id, response: credential.toJSON() }),
      redirect: "manual",
    });
    if (!finish.ok) throw new Error();
    const completed = await finish.json();
    const redirectTo = completed.redirect_to;
    if (
      typeof redirectTo !== "string" ||
      !redirectTo.startsWith("/") ||
      redirectTo.startsWith("//")
    )
      throw new Error();
    location.assign(redirectTo);
  } catch {
    error.hidden = false;
  }
});
