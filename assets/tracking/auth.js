(function () {
  const config = window.LearningTrackingConfig;

  function assertConfig() {
    if (
      !config?.supabaseUrl ||
      config.supabaseUrl.includes("YOUR_PROJECT") ||
      !config?.supabaseAnonKey ||
      config.supabaseAnonKey.includes("YOUR_")
    ) {
      throw new Error(
        "Configure assets/tracking/config.js with your Supabase URL and anon key.",
      );
    }
  }

  let client;

  function getClient() {
    assertConfig();
    if (!client) {
      client = window.supabase.createClient(
        config.supabaseUrl,
        config.supabaseAnonKey,
      );
    }
    return client;
  }

  async function getSession() {
    const { data } = await getClient().auth.getSession();
    return data.session;
  }

  async function getUser() {
    const session = await getSession();
    return session?.user ?? null;
  }

  async function requireSession(redirectPath) {
    const session = await getSession();
    if (session) return session;
    const redirect = encodeURIComponent(
      redirectPath || window.location.pathname + window.location.search,
    );
    window.location.href = `./login.html?redirect=${redirect}`;
    return null;
  }

  async function sendMagicLink(email, redirectTo) {
    const { error } = await getClient().auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: {
        emailRedirectTo: redirectTo,
      },
    });
    if (error) throw error;
  }

  async function signOut() {
    await getClient().auth.signOut();
  }

  async function getProfile() {
    const user = await getUser();
    if (!user) return null;
    const { data, error } = await getClient()
      .from("profiles")
      .select("id, email, display_name, role")
      .eq("id", user.id)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async function handleAuthRedirectOnLoginPage() {
    const client = getClient();
    const params = new URLSearchParams(window.location.search);
    const redirect = params.get("redirect") || "./physics.html";

    const hash = window.location.hash.replace(/^#/, "");
    if (hash) {
      const hashParams = new URLSearchParams(hash);
      const accessToken = hashParams.get("access_token");
      const refreshToken = hashParams.get("refresh_token");
      if (accessToken && refreshToken) {
        await client.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        window.location.replace(redirect);
        return;
      }
    }

    const { data: { session } } = await client.auth.getSession();
    if (session) {
      window.location.replace(redirect);
    }
  }

  window.LearningAuth = {
    getClient,
    getSession,
    getUser,
    requireSession,
    sendMagicLink,
    signOut,
    getProfile,
    handleAuthRedirectOnLoginPage,
    functionsBaseUrl() {
      assertConfig();
      return `${config.supabaseUrl.replace(/\/$/, "")}/functions/v1`;
    },
    getAccessToken: async () => {
      const session = await getSession();
      return session?.access_token ?? null;
    },
  };
})();