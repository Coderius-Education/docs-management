import {
  ActionIcon,
  AppShell,
  Avatar,
  Burger,
  Divider,
  Group,
  Menu,
  NavLink as MantineNavLink,
  ScrollArea,
  Text,
  Title,
  UnstyledButton,
  useMantineColorScheme,
} from '@mantine/core';
import { useDisclosure, useLocalStorage } from '@mantine/hooks';
import {
  IconChevronDown,
  IconFileText,
  IconFlask,
  IconFolder,
  IconFolderOpen,
  IconHome,
  IconLayoutDashboard,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconLogout,
  IconMoon,
  IconPackages,
  IconSchool,
  IconSun,
} from '@tabler/icons-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, Outlet, useLocation } from 'react-router';

import { api } from '../api/client';
import { useMe, useSites, useSubjects } from '../api/hooks';
import { FocusModeContext } from '../lib/focusMode';
import {
  OTHER_GROUP,
  SIDEBAR_EDITING_KEY,
  groupSitesBySubject,
  subjectOfPath,
} from '../lib/subjectGroups';
import { closedStyles } from '../lib/closedStyles';
import { useSidebarSubjects } from '../lib/useClosedSubjects';

const MAIN_LINKS: { label: string; to: string; icon: typeof IconHome }[] = [
  { label: 'Dashboard', to: '/', icon: IconHome },
  { label: 'Concepten', to: '/concepten', icon: IconFileText },
  { label: 'Voorbeelden', to: '/voorbeelden', icon: IconPackages },
  { label: 'Klassen', to: '/klassen', icon: IconSchool },
  { label: 'Experimenten', to: '/experiments', icon: IconFlask },
];

function SidebarLink({
  label,
  to,
  active,
  icon,
}: {
  label: string;
  to: string;
  active: boolean;
  icon?: ReactNode;
}) {
  return (
    <MantineNavLink
      component={Link}
      to={to}
      label={label}
      leftSection={icon}
      active={active}
      aria-current={active ? 'page' : undefined}
    />
  );
}

export function Layout() {
  const [opened, { toggle, close }] = useDisclosure();
  const { data: me } = useMe();
  const { data: sites } = useSites();
  const { data: subjects } = useSubjects();
  const location = useLocation();
  const groups = groupSitesBySubject(sites, subjects);
  const folders = useSidebarSubjects(
    groups.length === 1 ? groups[0].key : subjectOfPath(location.pathname, groups),
  );
  const canvasRoute =
    (location.pathname.endsWith('/edit') &&
      new URLSearchParams(location.search).get('scope') === 'homepage') ||
    /^\/vakken\/[^/]+\/pagina$/.test(location.pathname);
  const editingRoute =
    canvasRoute ||
    /^\/sites\/[^/]+\/(edit|metadata)$/.test(location.pathname) ||
    /^\/klassen\/[^/]+$/.test(location.pathname);
  // Until the teacher chooses, only the page editors with a canvas start without the menu.
  const [editingMenu, setEditingMenu] = useLocalStorage<'open' | 'dicht' | null>({
    key: SIDEBAR_EDITING_KEY,
    defaultValue: null,
    getInitialValueInEffect: false,
  });
  const menuOpen = !editingRoute || (editingMenu ? editingMenu === 'open' : !canvasRoute);
  useEffect(() => close(), [location.pathname, close]);
  const { colorScheme, toggleColorScheme } = useMantineColorScheme();
  const [focus, setFocus] = useState(false);
  const focusMode = useMemo(() => ({ focus, setFocus }), [focus]);

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' });
    window.location.href = '/login';
  }

  return (
    <FocusModeContext.Provider value={focusMode}>
      <AppShell
        disabled={focus}
        header={{ height: 56 }}
        navbar={{
          width: 260,
          breakpoint: 'sm',
          collapsed: { mobile: !opened, desktop: !menuOpen },
        }}
        padding={focus ? 0 : 'md'}
      >
        <AppShell.Header>
          <Group h="100%" px="md" justify="space-between">
            <Group>
              <Burger
                opened={opened}
                onClick={toggle}
                hiddenFrom="sm"
                aria-label={opened ? 'Navigatie sluiten' : 'Navigatie openen'}
                aria-expanded={opened}
                size="sm"
              />
              {editingRoute && (
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  onClick={() => setEditingMenu(menuOpen ? 'dicht' : 'open')}
                  visibleFrom="sm"
                  aria-label={menuOpen ? 'Navigatie sluiten' : 'Navigatie openen'}
                  aria-expanded={menuOpen}
                >
                  {menuOpen ? (
                    <IconLayoutSidebarLeftCollapse size={20} />
                  ) : (
                    <IconLayoutSidebarLeftExpand size={20} />
                  )}
                </ActionIcon>
              )}
              <Title order={4} style={{ fontSize: 'clamp(14px, 3vw, 18px)' }}>
                Coderius Docs Beheer
              </Title>
            </Group>
            <Group gap="xs">
              <ActionIcon
                variant="subtle"
                onClick={toggleColorScheme}
                aria-label="Kleurschema wisselen"
              >
                {colorScheme === 'dark' ? (
                  <IconSun size={18} />
                ) : (
                  <IconMoon size={18} />
                )}
              </ActionIcon>
              {me && (
                <Menu position="bottom-end">
                  <Menu.Target>
                    <UnstyledButton>
                      <Group gap="xs">
                        <Avatar src={me.avatar_url} size="sm" radius="xl" />
                        <Text size="sm" visibleFrom="sm">
                          {me.name ?? me.login}
                        </Text>
                        <IconChevronDown size={14} />
                      </Group>
                    </UnstyledButton>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item
                      leftSection={<IconLogout size={14} />}
                      onClick={logout}
                    >
                      Uitloggen
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              )}
            </Group>
          </Group>
        </AppShell.Header>

        <AppShell.Navbar p="xs" aria-label="Hoofdmenu">
          <ScrollArea>
            {MAIN_LINKS.map(({ label, to, icon: Icon }) => (
              <SidebarLink
                key={to}
                label={label}
                to={to}
                icon={<Icon size={16} />}
                active={to === '/' ? location.pathname === '/' : location.pathname.startsWith(to)}
              />
            ))}
            <Divider my="xs" label="Cursussen per vak" labelPosition="left" />
            {groups.map((group) => {
              const open = folders.isOpen(group.key);
              const Icon = open ? IconFolderOpen : IconFolder;
              const page = `/vakken/${group.key}/pagina`;
              const isCurrent = (slug: string) =>
                location.pathname.split('/').slice(1, 3).join('/') === `sites/${slug}`;
              return (
                <MantineNavLink
                  key={group.key}
                  component="button"
                  type="button"
                  label={group.title}
                  leftSection={<Icon size={16} />}
                  opened={open}
                  onChange={() => folders.toggle(group.key)}
                  aria-expanded={open}
                  // A closed folder still shows where you are.
                  active={
                    !open &&
                    (location.pathname === page || group.sites.some((site) => isCurrent(site.slug)))
                  }
                  variant="subtle"
                  styles={closedStyles(open)}
                >
                  {group.key !== OTHER_GROUP && (
                    <SidebarLink
                      label="Vakpagina"
                      to={page}
                      icon={<IconLayoutDashboard size={14} />}
                      active={location.pathname === page}
                    />
                  )}
                  {group.sites.map((site) => (
                    <SidebarLink
                      key={site.slug}
                      label={site.display_name}
                      to={`/sites/${site.slug}`}
                      active={isCurrent(site.slug)}
                    />
                  ))}
                </MantineNavLink>
              );
            })}
          </ScrollArea>
        </AppShell.Navbar>

        <AppShell.Main>
          <Outlet />
        </AppShell.Main>
      </AppShell>
    </FocusModeContext.Provider>
  );
}
