<script lang="ts">
  // external exports
  import Icon from "@iconify/svelte";

  // internal exports
  import { selectedDashboardMenuUpdater } from "../store/store";
  import type { dashboardMenuList } from "$lib/Util";
  import { dashboardMenuData } from "$lib/uidata";
  import { menuHref } from "$lib/links";

  export let data;
  console.log(`User: ${data.user}`);
  let userInfo: string = data.user ? data.user.name : "No users";
  let userAvatar: string = data.user ? data.user.picture : "";

  let sidebarExpanded = true; // Variable to track sidebar state
  // a 50px avatar would overflow the 70px collapsed rail
  $: avatarSize = sidebarExpanded ? 50 : 30;

  const toggleSidebar = () => {
    sidebarExpanded = !sidebarExpanded; // Toggle sidebar state
    const spans = document.querySelectorAll(
      ".dashboard-sidebar span"
    ) as NodeListOf<HTMLElement>;
    spans.forEach((span: HTMLElement) => {
      span.style.display = sidebarExpanded ? "inline" : "none";
    });

    const sidebar = document.querySelector(".dashboard-sidebar");
    if (sidebar instanceof HTMLElement) {
      sidebar.style.width = sidebarExpanded ? "25vw" : "70px";
    }

    // Change icon based on sidebar state
    const icon = document.querySelector(".sidebar-toggle-icon");
    if (icon instanceof HTMLElement) {
      icon.setAttribute(
        "icon",
        sidebarExpanded ? "mdi:menu-close" : "mdi:menu-open"
      );
    }
  };

  //  this function is to ensure accessibility
  const handleKeyDown: (key: keyof typeof dashboardMenuList) => void = (
    dashboardMenuKey: keyof typeof dashboardMenuList
  ) => {
    console.log(dashboardMenuKey);
  };
</script>

<div class="w-1/4 p-5 flex flex-col gap-20 relative dashboard-sidebar">
  <button
    type="button"
    on:click={toggleSidebar}
    class="absolute top-2 right-2 text-black"
    ><Icon
      icon={sidebarExpanded ? "mdi:menu-open" : "mdi:menu-close"}
      class="user-menu-icon"
      style="width:30px; height:30px; color:#000000"
    /></button
  >
  <a
    href={menuHref("/data/profile")}
    class="dashboard_menu_icon user-menu cursor-pointer rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-900"
    on:click={() =>
      selectedDashboardMenuUpdater(dashboardMenuData.profile.location)}
  >
    <img
      alt="Profile"
      style="width: {avatarSize}px; height: {avatarSize}px"
      src={userAvatar}
    />
    <span class="text-cyan-900 hover:underline">Hi {userInfo}</span>
  </a>

  <div class="dashboard_user_menu_options">
    {#each Object.entries(dashboardMenuData) as [_menukey, menuValue]}
      <a
        href={menuHref(menuValue.url)}
        class="p-2 user-menu cursor-pointer"
        on:keydown={() => handleKeyDown("PORTFOLIO")}
        on:click={() => selectedDashboardMenuUpdater(menuValue.location)}
      >
        <Icon
          icon={menuValue.iconName}
          class="user-menu-icon"
          style={menuValue.style}
        />
        <span>{menuValue.menuName}</span>
      </a>
    {/each}
  </div>

  <div class="dashboard_user_menu_options">
    <a href="/logout" class="p-2 user-menu cursor-pointer">
      <Icon
        icon="mdi:logout"
        class="user-menu-icon"
        style="width: 25px; height: 25px;"
      />
      <span>Logout</span>
    </a>
  </div>
</div>

<style lang="scss">
  @import "../styles/_shared.scss";
  // US-521: the menu keeps the old teal until item 2 (legacy values).

  .dashboard-sidebar {
    background-color: $legacy-tealwhite;
    width: 25vw;
    display: flex;
    justify-content: flex-start;
    align-items: center;
    padding-top: 2em;
    transition: width 0.5s ease;

    .dashboard_user_menu_options {
      display: grid;
      grid-template-columns: 1fr;
      grid-template-rows: repeat(5, 1fr);
      // US-474: grows past 50vh when the links need more room, so the last
      // ones never run under Logout.
      min-height: 50vh;
      width: 100%;
      justify-items: center;
    }

    .user-menu {
      color: $legacy-primary-color;
      @include flex(row, flex-start, center, 1em);
      width: 50%;
      margin: 0;
      transition: color 0.5s ease;

      &:hover {
        color: $legacy-primary-button;
      }
    }

    :global(.user-menu-icon) {
      flex-shrink: 0;
    }
  }

  @media screen and (max-width: $breakingpoint_medium) {
    .dashboard-sidebar {
      width: 35vw;
    }
  }

  @media screen and (max-width: $breakingpoint_mobile) {
    .dashboard-sidebar {
      display: flex;
      align-items: center;

      .dashboard_menu_icon {
        justify-content: center;
      }

      .dashboard_user_menu_options {
        margin: 0;

        .user-menu {
          width: 100%;
          display: grid;
          grid-template-columns: 1fr;
          justify-items: center;
        }
      }
    }
  }
</style>
