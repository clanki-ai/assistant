import { usePathname, useRouter } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { type ReactElement, type ReactNode, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import DrawerLayout, {
  DrawerKeyboardDismissMode,
  type DrawerLayoutMethods,
  DrawerLockMode,
  DrawerType,
} from "react-native-gesture-handler/ReanimatedDrawerLayout";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { appsQuery } from "@clanki/client/data/apps";
import { scheduledTasksQuery } from "@clanki/client/data/chats";
import { AttentionDot } from "#/components/attention-dot.tsx";
import { AppIcon } from "#/components/app-icon.tsx";
import { ClankiMark } from "#/components/clanki-mark.tsx";
import { BodyText } from "#/components/body-text.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Chevron } from "#/components/section.tsx";
import { chooseConnection } from "#/lib/choose-connection.ts";
import { useSession } from "#/lib/connection.ts";
import { formatTime } from "#/lib/format-time.ts";
import { OpenSidebarContext } from "#/lib/open-sidebar.ts";
import { getConnectionName } from "#/lib/server-name.ts";
import { useColors } from "#/lib/theme.ts";
import { useUpdateNotice } from "#/lib/update-notice.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

const MAX_WIDTH = 340;
/** More than a list needs to start scrolling, so that a table in the chat scrolls instead. */
const MIN_SWIPE = 15;

/** Lies next to the whole navigation, because nothing inside a screen can cover its header. */
export function SidebarLayout({ children }: { children: ReactNode }) {
  const drawer = useRef<DrawerLayoutMethods>(null);
  const { width } = useWindowDimensions();
  const colors = useColors();
  const [isOpen, setIsOpen] = useState(false);
  // On the other screens, the same swipe goes back.
  const isOnChat = usePathname() === "/";
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <DrawerLayout
        ref={drawer}
        drawerWidth={Math.min(width * 0.82, MAX_WIDTH)}
        drawerType={DrawerType.SLIDE}
        drawerBackgroundColor={colors.background}
        drawerLockMode={isOnChat ? DrawerLockMode.UNLOCKED : DrawerLockMode.LOCKED_CLOSED}
        edgeWidth={width}
        minSwipeDistance={MIN_SWIPE}
        keyboardDismissMode={DrawerKeyboardDismissMode.ON_DRAG}
        overlayColor={colors.scrim}
        onDrawerStateChanged={(_, willShow) => setIsOpen(willShow)}
        renderNavigationView={() => (
          // It stays there when it is closed, where VoiceOver would still find it.
          <View style={{ flex: 1 }} accessibilityElementsHidden={!isOpen}>
            <Sidebar onLeave={() => drawer.current?.closeDrawer()} />
          </View>
        )}
      >
        <OpenSidebarContext value={() => drawer.current?.openDrawer()}>
          {children}
        </OpenSidebarContext>
      </DrawerLayout>
    </GestureHandlerRootView>
  );
}

function Sidebar({ onLeave }: { onLeave: () => void }) {
  const router = useRouter();
  const colors = useColors();
  const connectionName = getConnectionName(useSession());
  const { top, bottom } = useSafeAreaInsets();
  const { data: apps, error, reload, isReloading } = useScreenQuery(appsQuery());
  const scheduled = useScreenQuery(scheduledTasksQuery());
  const updateNotice = useUpdateNotice();

  const go = (to: Parameters<typeof router.push>[0]) => {
    router.push(to);
    onLeave();
  };

  return (
    <View
      style={{
        flex: 1,
        paddingTop: top,
        paddingBottom: Math.max(bottom, 12),
        borderRightWidth: 1,
        borderRightColor: colors.border,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          paddingLeft: 20,
          paddingRight: 8,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Switch, ${connectionName}`}
          onPress={chooseConnection}
          style={({ pressed }) => ({
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            opacity: pressed ? 0.5 : 1,
          })}
        >
          <ClankiMark size={32} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 20, fontWeight: "700" }}>Clanki</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text
                numberOfLines={1}
                style={{ flexShrink: 1, color: colors.mutedText, fontSize: 15 }}
              >
                {connectionName}
              </Text>
              <Chevron isChoice />
            </View>
          </View>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close the menu"
          onPress={onLeave}
          style={({ pressed }) => ({
            width: 44,
            height: 44,
            alignItems: "center",
            justifyContent: "center",
            opacity: pressed ? 0.5 : 1,
          })}
        >
          <SymbolView name="xmark" size={17} weight="medium" tintColor={colors.mutedText} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 8, paddingVertical: 16 }}>
        <SidebarHeader title="Apps" />
        {apps?.map(({ slug, name, icon }) => (
          <SidebarRow
            key={slug}
            icon={<AppIcon icon={icon} />}
            title={name}
            onPress={() => go({ pathname: "/apps/[slug]", params: { slug } })}
          />
        ))}
        <View style={{ paddingHorizontal: 12, gap: 12 }}>
          {apps?.length === 0 ? (
            <BodyText isMuted>
              No apps yet. An app is a page that shows your data. Ask for one in the chat.
            </BodyText>
          ) : null}
          {!apps && !error ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
          <LoadError
            title="Could not load the apps"
            error={error}
            isRetrying={isReloading}
            onRetry={reload}
          />
        </View>
        {scheduled.error || (scheduled.data && scheduled.data.length > 0) ? (
          <View style={{ paddingTop: 20 }}>
            <SidebarHeader title="Scheduled tasks" />
            {scheduled.data?.map((task) => (
              <SidebarRow
                key={task.id}
                icon={<PageIcon name="clock" />}
                title={task.title}
                detail={`Starts ${formatTime(task.startsAt)}`}
                onPress={() =>
                  go({ pathname: "/scheduled-tasks/[taskId]", params: { taskId: task.id } })
                }
              />
            ))}
            <View style={{ paddingHorizontal: 12 }}>
              <ErrorAlert title="Could not load the scheduled tasks" error={scheduled.error} />
            </View>
          </View>
        ) : null}
      </ScrollView>
      <View
        style={{
          paddingHorizontal: 8,
          paddingTop: 8,
          borderTopWidth: 1,
          borderTopColor: colors.border,
        }}
      >
        <SidebarRow
          icon={<PageIcon name="cylinder.split.1x2" />}
          title="Data"
          onPress={() => go("/entities")}
        />
        <SidebarRow
          icon={<PageIcon name="bolt" />}
          title="Automations"
          onPress={() => go("/automations")}
        />
        <SidebarRow
          icon={<PageIcon name="gearshape" />}
          title="Settings"
          attention={updateNotice}
          onPress={() => go("/settings")}
        />
      </View>
    </View>
  );
}

function SidebarHeader({ title }: { title: string }) {
  return (
    <Text
      accessibilityRole="header"
      style={{
        paddingHorizontal: 12,
        paddingBottom: 8,
        color: useColors().mutedText,
        fontSize: 15,
        fontWeight: "500",
      }}
    >
      {title}
    </Text>
  );
}

/** As wide as the icon of an app, so that all titles start at the same place. */
function PageIcon({ name }: { name: SymbolViewProps["name"] }) {
  return (
    <SymbolView
      name={name}
      size={22}
      tintColor={useColors().mutedText}
      style={{ width: 36, height: 24 }}
    />
  );
}

type SidebarRowProps = {
  icon: ReactElement;
  title: string;
  detail?: string;
  /** A dot, with what VoiceOver says for it. */
  attention?: string | undefined;
  onPress: () => void;
};

function SidebarRow({ icon, title, detail, attention, onPress }: SidebarRowProps) {
  const colors = useColors();
  const spokenValue = detail ?? attention;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityValue={spokenValue === undefined ? undefined : { text: spokenValue }}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 52,
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        paddingHorizontal: 12,
        borderRadius: 14,
        borderCurve: "continuous",
        backgroundColor: pressed ? colors.card : undefined,
      })}
    >
      {icon}
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ color: colors.text, fontSize: 17 }}>
          {title}
        </Text>
        {detail === undefined ? null : (
          <Text numberOfLines={1} style={{ color: colors.mutedText, fontSize: 14 }}>
            {detail}
          </Text>
        )}
      </View>
      {attention === undefined ? null : <AttentionDot />}
    </Pressable>
  );
}
