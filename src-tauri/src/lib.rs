#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod desktop;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub(crate) use desktop::{
    find_sidecar_exe, reading_web_origin, spawn_hidden_command, STUDY_BROWSER_WINDOW,
};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod hfut_helper;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod study_browser;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod study_browser_view;

#[cfg(any(target_os = "android", target_os = "ios"))]
mod mobile;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    desktop::run();

    #[cfg(any(target_os = "android", target_os = "ios"))]
    mobile::run();
}
