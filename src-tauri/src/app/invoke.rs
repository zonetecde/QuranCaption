/// Enregistre la liste unique des commandes IPC exposées au frontend.
pub fn register_invoke_handler(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder.invoke_handler(tauri::generate_handler![
        #[cfg(any(desktop, target_os = "android"))]
        crate::app::crashes::pending_crashes,
        #[cfg(any(desktop, target_os = "android"))]
        crate::app::crashes::resolve_crash,
        #[cfg(any(desktop, target_os = "android"))]
        crate::app::crashes::crash_activity,
        #[cfg(all(
            feature = "native-preview",
            any(desktop, target_os = "android")
        ))]
        crate::render::native_preview,
        #[cfg(all(feature = "native-preview", any(desktop, target_os = "android")))]
        crate::render::cpu_renderer_available,
        #[cfg(all(feature = "native-preview", target_os = "macos"))]
        crate::render::intel_renderer_name,
        #[cfg(all(feature = "native-preview", target_os = "android"))]
        crate::render::android_preview_mode,
        #[cfg(all(feature = "native-preview", target_os = "android"))]
        crate::render::android_compatibility,
        #[cfg(all(feature = "native-preview", target_os = "linux"))]
        crate::render::linux::preview_frame,
        #[cfg(all(
            feature = "native-preview",
            any(desktop, target_os = "android")
        ))]
        crate::render::export::render_project,
        #[cfg(all(feature = "native-preview", target_os = "android"))]
        crate::render::export::android_video_formats,
        #[cfg(all(feature = "native-preview", windows))]
        crate::render::export::windows_video_encoder,
        #[cfg(all(
            feature = "native-preview",
            any(desktop, target_os = "android")
        ))]
        crate::render::export::offscreen::render_preset_preview,
        #[cfg(all(
            feature = "native-preview",
            any(desktop, target_os = "android")
        ))]
        crate::render::export::cancel_export,
        crate::exports::reservations::set_export_paused,
        #[cfg(all(
            feature = "native-preview",
            any(desktop, target_os = "android")
        ))]
        crate::render::export::render_progress,
        crate::quran_resources::resource_catalog,
        crate::quran_resources::resource_list,
        crate::quran_resources::resource_install,
        crate::quran_resources::resource_read,
        crate::quran_resources::resource_verses,
        crate::quran_resources::resource_preview,
        crate::quran_resources::resource_remove,
        crate::ai::trim::run_advanced_ai_trim_batch_streaming,
        crate::ai::trim::prepare_manual_ai_prompt,
        crate::ai::translate::run_ai_project_translation_batch_streaming,
        crate::ai::speech::transcribe_audio_chunk,
        crate::ai::speech::rearrange_subtitle_words,
        crate::ai::speech::detect_subtitle_references,
        crate::ai::speech::detect_subtitle_corrections,
        crate::ai::speech::add_speech_tashkeel,
        crate::ai::speech::suggest_meaning_export_ranges,
        crate::ai::bold::run_advanced_ai_bold_batch_streaming,
        crate::ai::subtitle_split::run_advanced_ai_subtitle_split_batch_streaming,
        crate::ai::wbw_translation::run_advanced_ai_wbw_translation_batch_streaming,
        crate::ai::review::run_ai_translation_review_batch_streaming,
        crate::auth::migrate_v3_accounts,
        crate::auth::storage::quran_auth_secure_set,
        crate::auth::storage::quran_auth_secure_get,
        crate::auth::storage::quran_auth_secure_delete,
        crate::auth::hugging_face_account_connect,
        crate::auth::hugging_face_account_status,
        crate::auth::storage::hugging_face_account_disconnect,
        #[cfg(desktop)]
        crate::integrations::downloads::download_from_youtube,
        #[cfg(target_os = "android")]
        crate::android::export::capture_android_preview,
        #[cfg(target_os = "android")]
        crate::android::export::resolve_android_directory,
        #[cfg(target_os = "android")]
        crate::android::export::save_android_download_file,
        #[cfg(target_os = "android")]
        crate::android::export::publish_android_export,
        #[cfg(target_os = "android")]
        crate::android::export::android_export_name,
        #[cfg(target_os = "android")]
        crate::android::export::open_android_export,
        #[cfg(target_os = "android")]
        crate::android::export::share_android_export,
        #[cfg(target_os = "android")]
        crate::android::export::import_android_media,
        #[cfg(target_os = "android")]
        crate::android::export::pick_android_background_folder,
        #[cfg(target_os = "android")]
        crate::android::export::pick_android_export_folder,
        #[cfg(target_os = "android")]
        crate::android::export::set_android_export_keep_screen_on,
        #[cfg(target_os = "android")]
        crate::android::export::set_android_landscape_allowed,
        #[cfg(target_os = "android")]
        crate::android::export::start_android_export_foreground_service,
        #[cfg(target_os = "android")]
        crate::android::export::update_android_export_foreground_service,
        #[cfg(target_os = "android")]
        crate::android::export::mark_android_export_background_ready,
        #[cfg(target_os = "android")]
        crate::android::export::stop_android_export_foreground_service,
        #[cfg(target_os = "android")]
        crate::android::export::is_android_export_notification_cancelled,
        #[cfg(target_os = "android")]
        crate::android::stream::get_local_media_url,
        crate::media::metadata::get_duration,
        crate::storage::files::get_new_file_path,
        crate::storage::files::save_binary_file,
        crate::storage::files::save_file,
        crate::storage::files::save_export_file,
        crate::storage::project_archive::pack_project_archive,
        crate::storage::project_archive::unpack_project_archive,
        crate::storage::project_archive::legacy_projects,
        crate::storage::files::copy_file,
        crate::storage::files::copy_file_with_progress,
        crate::storage::http::download_file,
        crate::storage::files::delete_file,
        crate::storage::files::move_file,
        crate::storage::http::send_http_get,
        crate::storage::http::send_http_text,
        crate::media::thumbnail_templates::get_thumbnail_templates,
        crate::exports::persistence::load_export_entries,
        crate::exports::persistence::merge_export_entries,
        crate::exports::reservations::begin_media_removal,
        crate::exports::reservations::end_media_removal,
        crate::exports::reservations::reserve_export_media,
        crate::exports::reservations::release_export_media,
        crate::media::system_fonts::get_system_fonts,
        crate::media::system_fonts::get_system_font_sources,
        crate::storage::explorer::open_directory,
        crate::storage::explorer::open_explorer_with_file_selected,
        crate::media::metadata::get_video_dimensions,
        crate::media::metadata::timeline_streams,
        #[cfg(target_os = "ios")]
        crate::media::timeline_thumbnails::get_ios_frame,
        crate::media::timeline_thumbnails::get_video_timeline_thumbnails,
        crate::media::audio_timestamps::audio_timestamp_stretch_ms,
        crate::media::audio_timestamps::normalize_audio_timestamps,
        crate::media::processing::cut_audio,
        crate::media::processing::apply_audio_effect,
        crate::media::processing::measure_audio_loudness,
        crate::media::processing::change_media_speed,
        crate::media::processing::preview_audio_effect,
        crate::media::processing::cut_video,
        crate::media::processing::concat_audio,
        crate::segmentation::operation::begin_segmentation_operation,
        crate::segmentation::operation::cancel_segmentation_operation,
        crate::segmentation::cloud::segment_quran_audio,
        crate::segmentation::cloud::create_quran_alignment_batch,
        crate::segmentation::cloud::segment_quran_audio_batch,
        crate::segmentation::cloud::get_segmentation_mfa_timestamps_session,
        #[cfg(not(target_os = "ios"))]
        crate::segmentation::local::segment_quran_audio_local,
        #[cfg(not(target_os = "ios"))]
        crate::segmentation::local::align_quran_words_local,
        #[cfg(not(target_os = "ios"))]
        crate::segmentation::local::recitation_engine_word_alignment_available,
        #[cfg(not(target_os = "ios"))]
        crate::segmentation::local::tilawa_audio,
        crate::segmentation::resources::tilawa_status,
        crate::segmentation::resources::tilawa_resource,
        crate::segmentation::resources::prepare_recitation_engine,
        crate::segmentation::resources::recitation_engine_status,
        crate::segmentation::resources::recitation_engine_download_size,
        crate::segmentation::hifz::generate_hifz_audio,
        crate::segmentation::cloud::preload_recitations,
        crate::segmentation::cloud::preload_segments,
        crate::segmentation::cloud::preload_audio_recitations,
        crate::segmentation::cloud::preload_audio,
        #[cfg(desktop)]
        crate::integrations::discord::init_discord_rpc,
        #[cfg(desktop)]
        crate::integrations::discord::update_discord_activity,
        #[cfg(desktop)]
        crate::integrations::discord::clear_discord_activity,
        #[cfg(desktop)]
        crate::integrations::discord::close_discord_rpc,
        #[cfg(desktop)]
        crate::app::screenshot::capture_screen_for_color_picker,
        #[cfg(all(windows, feature = "native-preview"))]
        crate::app::screenshot::sample_preview_pixel,
        #[cfg(target_os = "ios")]
        crate::media::waveform::play_ios_audio,
        #[cfg(target_os = "ios")]
        crate::media::waveform::mix_ios_audio,
        crate::media::waveform::get_audio_waveform,
        crate::binaries::commands::diagnose_media_binaries,
        #[cfg(windows)]
        crate::binaries::managed::media_dependencies_status,
        #[cfg(windows)]
        crate::binaries::managed::media_dependencies_check_updates,
        #[cfg(windows)]
        crate::binaries::managed::install_media_dependency,
        #[cfg(desktop)]
        crate::integrations::youtube::youtube_auth_status,
        #[cfg(desktop)]
        crate::integrations::youtube::youtube_connect,
        #[cfg(desktop)]
        crate::integrations::youtube::youtube_disconnect,
        #[cfg(desktop)]
        crate::integrations::youtube::youtube_upload_video,
        #[cfg(not(target_os = "ios"))]
        crate::integrations::stock_media::pinterest::download_pinterest_hls,
        crate::integrations::stock_media::search_stock_media,
        #[cfg(desktop)]
        crate::app::updater::check_qc_update,
        crate::app::updater::update_target,
        crate::app::updater::play_update_code,
    ])
}
