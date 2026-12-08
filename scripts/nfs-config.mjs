export const NFS_NAVIGATION_ITEMS = [
  { id: "ansible", page: "page:ansible", title: "Ansible" },
  { id: "templates", path: "/create", title: "Self-service" },
  {
    id: "execution-environments",
    page: "page:automation-content/ee",
    title: "Execution Environments",
  },
  {
    id: "collections",
    page: "page:automation-content/collections",
    title: "Collections",
  },
  {
    id: "repositories",
    page: "page:automation-content/repositories",
    title: "Git repositories",
  },
  {
    id: "administration",
    title: "Administration",
    placement: "bottom",
    children: [{ id: "rbac", path: "/rbac", title: "RBAC" }],
  },
  {
    id: "settings",
    path: "/settings",
    title: "Settings",
    placement: "bottom",
  },
];

export const NFS_NAVIGATION_TOP_OFFSET = 64;

export function configureNfsNavigation(config) {
  config.portal = {
    ...config.portal,
    navigation: {
      ...config.portal?.navigation,
      topOffset: NFS_NAVIGATION_TOP_OFFSET,
      items: NFS_NAVIGATION_ITEMS,
    },
  };
  return config;
}

export function configureMockAap(config) {
  config.ansible.rhaap.baseUrl = "${AAP_HOST_URL}";
  config.ansible.rhaap.token = "${AAP_TOKEN}";
  for (const environment of ["development", "production"]) {
    Object.assign(config.auth.providers.rhaap[environment], {
      host: "${AAP_PUBLIC_URL}",
      tokenHost: "${AAP_HOST_URL}",
      clientId: "${OAUTH_CLIENT_ID}",
      clientSecret: "${OAUTH_CLIENT_SECRET}",
    });
  }
  return config;
}

export function mockAapServiceEnvironment() {
  return {
    AAP_PUBLIC_URL: "${AAP_PUBLIC_URL:-http://localhost:8099}",
    AAP_TOKEN: "${AAP_TOKEN:-local-mock-token}",
    OAUTH_CLIENT_ID: "${OAUTH_CLIENT_ID:-portal-local-mock}",
    OAUTH_CLIENT_SECRET: "${OAUTH_CLIENT_SECRET:-portal-local-mock-secret}",
  };
}
