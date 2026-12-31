'use client';

import {
  ActionIcon,
  Button,
  Group,
  Indicator,
  Menu,
  Popover,
  ScrollArea,
  Stack,
  Text,
  ThemeIcon,
  UnstyledButton,
} from '@mantine/core';
import { IconBell, IconBellCheck, IconChevronDown } from '@tabler/icons-react';
import { type ComponentType, type ElementType, useState } from 'react';
import { Pill } from './StatusBadge';
import { COLORS } from './theme';

export interface QuickAction {
  label: string;
  href: string;
  icon: ComponentType<{ size?: number; stroke?: number; color?: string }>;
}

/**
 * "Quick actions" as on CoreStock: a short menu of things this person can
 * start from anywhere. Built from their permissions by the host app, so it
 * never offers a screen they would be turned away from; with nothing to offer
 * there is no button at all.
 */
export const QuickActions = ({
  actions,
  linkComponent: Link,
}: {
  actions: QuickAction[];
  linkComponent: ElementType;
}) => {
  if (actions.length === 0) return null;
  return (
    <Menu position="bottom-end" width={230} radius="md" shadow="md">
      <Menu.Target>
        <Button rightSection={<IconChevronDown size={18} />} visibleFrom="xs">
          Quick actions
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>Quick Actions</Menu.Label>
        {actions.map((action) => (
          <Menu.Item
            key={action.href}
            component={Link as 'a'}
            href={action.href}
            leftSection={
              <action.icon size={19} stroke={1.6} color={COLORS.muted} />
            }
            c={COLORS.muted}
            fw={500}
            py={10}
          >
            {action.label}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
};

/** One notification in the header bell. */
export interface BellItem {
  id: string;
  title: string;
  body: string;
  /** What the recipient needs to do (NTF-005). */
  action?: string | null;
  urgency?: 'normal' | 'high' | 'critical';
  /** Sent again because the record was still waiting. */
  escalated?: boolean;
  link: string | null;
  createdAt: string;
  readAt: string | null;
}

const URGENCY_PILLS = {
  critical: { tone: 'danger', label: 'Critical' },
  high: { tone: 'warning', label: 'High' },
} as const;

/**
 * The header bell: unread count and the latest notifications (NTF-002, in
 * app). Each one with a record is a real link to it (tracker 15): selecting
 * it opens the record, marks the notification read and closes the list.
 * "Mark all read" clears the count.
 */
export const NotificationBell = ({
  items = [],
  unread = 0,
  onOpen,
  onMarkAllRead,
  formatTime = (iso: string) => iso,
  linkComponent: Link = 'a',
  preferencesHref,
}: {
  items?: BellItem[];
  unread?: number;
  /** Called as a notification is selected, e.g. to mark it read. */
  onOpen?: (item: BellItem) => void;
  onMarkAllRead?: () => void;
  formatTime?: (iso: string) => string;
  /** The app's link (next/link), so opening a record is a client navigation. */
  linkComponent?: ElementType;
  /** Where the user chooses which notifications they get (NTF-004). */
  preferencesHref?: string;
}) => {
  const [opened, setOpened] = useState(false);
  return (
    <Popover
      position="bottom-end"
      width={360}
      radius="md"
      shadow="md"
      opened={opened}
      onChange={setOpened}
    >
      <Indicator
        label={unread > 99 ? '99+' : unread}
        size={18}
        disabled={unread === 0}
        color="red.9"
        offset={4}
      >
        {/* The button itself, so it is what is announced as opening a panel. */}
        <Popover.Target>
          <ActionIcon
            variant="default"
            size={40}
            radius="md"
            aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
            style={{ borderColor: COLORS.border }}
            onClick={() => setOpened((current) => !current)}
          >
            <IconBell size={20} stroke={1.6} color={COLORS.secondaryText} />
          </ActionIcon>
        </Popover.Target>
      </Indicator>
      <Popover.Dropdown p={0}>
        {items.length === 0 ? (
          <Stack align="center" gap={6} p="lg">
            <ThemeIcon variant="light" size={44} radius="xl">
              <IconBellCheck size={22} />
            </ThemeIcon>
            <Text fw={600} c={COLORS.title}>
              You&apos;re all caught up
            </Text>
            <Text size="sm" c={COLORS.muted} ta="center">
              Alerts for overdue checks, Defects and approvals appear here.
            </Text>
          </Stack>
        ) : (
          <>
            <Group justify="space-between" px="md" py="sm">
              <Text fw={600} c={COLORS.title}>
                Notifications
              </Text>
              {unread > 0 && onMarkAllRead && (
                <Button variant="subtle" size="compact-xs" onClick={onMarkAllRead}>
                  Mark all read
                </Button>
              )}
            </Group>
            <ScrollArea.Autosize mah={420}>
              <Stack gap={0}>
                {items.map((item) => {
                  const urgency =
                    item.urgency && item.urgency !== 'normal'
                      ? URGENCY_PILLS[item.urgency]
                      : null;
                  const content = (
                    <>
                      {(urgency || item.escalated) && (
                        <Group gap={4} mb={4}>
                          {urgency && (
                            <Pill tone={urgency.tone} size="xs">
                              {urgency.label}
                            </Pill>
                          )}
                          {item.escalated && (
                            <Pill tone="danger" size="xs">
                              Escalated
                            </Pill>
                          )}
                        </Group>
                      )}
                      <Text size="sm" fw={item.readAt ? 500 : 700} c={COLORS.title}>
                        {item.title}
                      </Text>
                      <Text size="xs" c={COLORS.muted} lineClamp={2}>
                        {item.body}
                      </Text>
                      {item.action && (
                        <Text size="xs" c={COLORS.secondaryText} fw={600} lineClamp={2} mt={2}>
                          {item.action}
                        </Text>
                      )}
                      <Text size="xs" c={COLORS.muted} mt={2}>
                        {formatTime(item.createdAt)}
                      </Text>
                    </>
                  );
                  const style = {
                    display: 'block',
                    borderTop: `1px solid ${COLORS.border}`,
                    backgroundColor: item.readAt ? undefined : 'var(--mantine-color-brand-0)',
                  };
                  const select = () => {
                    onOpen?.(item);
                    setOpened(false);
                  };
                  return item.link ? (
                    <UnstyledButton
                      key={item.id}
                      component={Link as 'a'}
                      href={item.link}
                      onClick={select}
                      px="md"
                      py="sm"
                      style={style}
                    >
                      {content}
                    </UnstyledButton>
                  ) : (
                    <UnstyledButton key={item.id} onClick={select} px="md" py="sm" style={style}>
                      {content}
                    </UnstyledButton>
                  );
                })}
              </Stack>
            </ScrollArea.Autosize>
          </>
        )}
        {preferencesHref && (
          <UnstyledButton
            component={Link as 'a'}
            href={preferencesHref}
            onClick={() => setOpened(false)}
            px="md"
            py="sm"
            style={{ display: 'block', borderTop: `1px solid ${COLORS.border}` }}
          >
            <Text size="sm" fw={600} c="brand.7" ta="center">
              Notification preferences
            </Text>
          </UnstyledButton>
        )}
      </Popover.Dropdown>
    </Popover>
  );
};
