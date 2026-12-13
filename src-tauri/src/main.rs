#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::webview::{PermissionKind, PermissionResponse};

fn desktop_permission_response(window_label: &str, kind: PermissionKind) -> PermissionResponse {
    match (window_label, kind) {
        // The local workbench uses the camera only for the explicit Run / Start PC Camera flows.
        ("main", PermissionKind::Camera) => PermissionResponse::Allow,
        _ => PermissionResponse::Default,
    }
}

fn main() {
    tauri::Builder::default()
        .on_permission_request(|webview, kind| {
            desktop_permission_response(webview.label(), kind)
        })
        .run(tauri::generate_context!())
        .expect("error while running MechaSim");
}

#[cfg(test)]
mod tests {
    use super::{desktop_permission_response, PermissionKind, PermissionResponse};

    #[test]
    fn camera_is_allowed_only_in_the_main_window() {
        assert!(matches!(
            desktop_permission_response("main", PermissionKind::Camera),
            PermissionResponse::Allow
        ));
        assert!(matches!(
            desktop_permission_response("other", PermissionKind::Camera),
            PermissionResponse::Default
        ));
    }

    #[test]
    fn unrelated_permissions_keep_the_platform_default() {
        assert!(matches!(
            desktop_permission_response("main", PermissionKind::Microphone),
            PermissionResponse::Default
        ));
    }
}
