/// Systems home cards and the per-system page (info / games / ROM hacks).
///
/// The web edition renders the same layout from `assets/app.js` and
/// `assets/systems-home.css`. Everything is painted with egui primitives so the
/// cards can layer a cover-fit background, a gradient shade, the device image
/// and the logo without external widgets.

use eframe::egui::{
    self, Align, Align2, Color32, CornerRadius, CursorIcon, FontId, Layout, Rect, RichText, Sense,
    Stroke, StrokeKind, Vec2,
};

use crate::system_media::MediaKind;
use crate::systems_info::{self, SystemProfile};
use crate::ui::theme;
use crate::ui::{RomShelfApp, SystemTab, View};

const ROMHACKING_URL: &str = "https://www.romhacking.net/hacks/";

#[derive(Clone, Copy)]
enum ButtonStyle {
    Primary,
    Secondary,
    Disabled,
}

impl RomShelfApp {
    /// The systems section on the dashboard: a header and one card per system in
    /// catalogue order. Clicking a card opens the system page.
    pub(crate) fn systems_home_section(&mut self, ui: &mut egui::Ui) {
        let title = self.tr("الأجهزة", "Systems");
        let subtitle = self.tr(
            "اختر جهازًا لعرض معلوماته أو ألعابه.",
            "Pick a system to see its details or games.",
        );
        let empty_label = self.tr("لا ألعاب", "No games");

        if self.systems_catalog.profiles().is_empty() {
            ui.heading(title);
            ui.label(
                RichText::new(self.tr(
                    "تعذّر تحميل كتالوج الأجهزة. تأكد من وجود rust/data/systems-info.json بجانب التطبيق.",
                    "Could not load the systems catalogue. Make sure rust/data/systems-info.json ships next to the app.",
                ))
                .size(11.5)
                .color(theme::current().danger),
            );
            return;
        }

        let mut counts: std::collections::HashMap<String, usize> =
            std::collections::HashMap::new();
        for item in &self.state.items {
            let id = systems_info::catalog_id(&item.system);
            *counts.entry(id.to_string()).or_insert(0) += 1;
        }

        let look = theme::current();
        let rtl = self.rtl();
        let ctx = ui.ctx().clone();
        let total = self.systems_catalog.profiles().len();
        let count_number = format_number(total);
        let count_word = self.tr("جهازًا", "systems");

        ui.horizontal(|ui| {
            ui.vertical(|ui| {
                ui.label(RichText::new(title).size(18.0).strong());
                ui.label(
                    RichText::new(subtitle)
                        .size((look.body_size - 1.0).max(10.0))
                        .color(look.muted),
                );
            });
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                pill_badge_count(ui, &count_number, count_word, look.accent_soft, look.accent, rtl);
            });
        });
        ui.add_space(10.0);

        let width = ui.available_width().max(200.0);
        let compact = width < 640.0;
        let min_card_w = if compact { 190.0 } else { 282.0 };
        let gap = if compact { 12.0 } else { 18.0 };
        let columns = (((width + gap) / (min_card_w + gap)).floor() as usize).max(1);
        let card_w = ((width - gap * (columns.saturating_sub(1) as f32)) / columns as f32)
            .max(150.0)
            - 0.5;
        let card_h = if compact { 220.0 } else { 300.0 };

        let catalog = &self.systems_catalog;
        let media = &mut self.system_media;
        let profiles = catalog.profiles();
        let mut opened: Option<String> = None;
        let mut row_start = 0usize;
        while row_start < profiles.len() {
            let row_end = (row_start + columns).min(profiles.len());
            ui.horizontal(|ui| {
                ui.spacing_mut().item_spacing = egui::vec2(gap, 0.0);
                for profile in &profiles[row_start..row_end] {
                    let background = catalog
                        .media_path(&profile.background)
                        .and_then(|path| media.texture(&ctx, path.as_path(), MediaKind::Background));
                    let image = catalog
                        .media_path(&profile.image)
                        .and_then(|path| media.texture(&ctx, path.as_path(), MediaKind::Image));
                    let logo = catalog
                        .media_path(&profile.logo)
                        .and_then(|path| media.texture(&ctx, path.as_path(), MediaKind::Logo));
                    let count = counts.get(&profile.id).copied().unwrap_or(0);
                    if paint_system_card(
                        ui,
                        profile,
                        count,
                        card_w,
                        card_h,
                        rtl,
                        compact,
                        empty_label,
                        background,
                        image,
                        logo,
                    ) {
                        opened = Some(profile.id.clone());
                    }
                }
            });
            ui.add_space(if compact { 12.0 } else { 18.0 });
            row_start = row_end;
        }

        if let Some(id) = opened {
            self.system_open = Some(id);
            self.system_tab = SystemTab::Info;
            self.scroll_to_top = true;
            ui.ctx().request_repaint();
        }
    }

    /// Full page for one system, opened from a dashboard card.
    pub(crate) fn system_page(&mut self, ui: &mut egui::Ui, id: &str) {
        let Some(profile) = self.systems_catalog.by_id(id).cloned() else {
            self.system_open = None;
            return;
        };
        let ctx = ui.ctx().clone();
        let rtl = self.rtl();
        let look = theme::current();

        let background = self
            .systems_catalog
            .media_path(&profile.background)
            .and_then(|path| self.system_media.texture(&ctx, path.as_path(), MediaKind::Background));
        let logo = self
            .systems_catalog
            .media_path(&profile.logo)
            .and_then(|path| self.system_media.texture(&ctx, path.as_path(), MediaKind::Logo));

        let items: Vec<usize> = self
            .state
            .items
            .iter()
            .enumerate()
            .filter(|(_, item)| systems_info::catalog_id(&item.system) == profile.id)
            .map(|(index, _)| index)
            .collect();
        let game_count = items.len();
        let (r, g, b) = profile.color_rgb();
        let sys_color = Color32::from_rgb(r, g, b);

        let width = ui.available_width().max(220.0);
        let compact = width < 640.0;
        let hero_radius = if compact { 18u8 } else { 24u8 };
        let hero_h = if compact { 270.0 } else { 350.0 };
        let pad_x = if compact {
            16.0
        } else {
            (width * 0.04).clamp(18.0, 40.0)
        };
        let container_w = (width - pad_x * 2.0).max(80.0);

        let mut close_requested = false;
        let mut requested_tab: Option<SystemTab> = None;
        let mut open_library = false;
        let mut open_catalog = false;
        let mut open_wiki = false;
        let mut open_romhacking = false;

        let (hero_rect, _) = ui.allocate_exact_size(egui::vec2(width, hero_h), Sense::hover());
        let painter = ui.painter().with_clip_rect(hero_rect);

        painter.rect_filled(
            hero_rect,
            CornerRadius::same(hero_radius),
            Color32::from_rgb(8, 12, 20),
        );
        if let Some(texture) = &background {
            paint_cover_texture(
                &painter,
                hero_rect,
                hero_radius,
                texture,
                Color32::WHITE,
            );
        }
        paint_rounded_shade(
            &painter,
            hero_rect,
            hero_radius as f32,
            &[
                (0.0, Color32::from_rgba_unmultiplied(4, 7, 12, 64)),
                (0.62, Color32::from_rgba_unmultiplied(4, 7, 12, 209)),
                (1.0, Color32::from_rgba_unmultiplied(4, 7, 12, 245)),
            ],
        );

        // Back pill at the top-start of the hero.
        let back_text = if rtl {
            format!("{} →", self.tr("رجوع", "Back"))
        } else {
            format!("← {}", self.tr("رجوع", "Back"))
        };
        let back_galley = painter.layout_no_wrap(
            back_text,
            FontId::proportional(11.5),
            Color32::WHITE,
        );
        let back_w = back_galley.size().x + 20.0;
        let back_h = 28.0;
        let back_x = if rtl {
            hero_rect.right() - pad_x - back_w
        } else {
            hero_rect.left() + pad_x
        };
        let back_rect = Rect::from_min_size(
            egui::pos2(back_x, hero_rect.top() + if compact { 16.0 } else { 22.0 }),
            egui::vec2(back_w, back_h),
        );
        let back_response = ui
            .interact(
                back_rect,
                ui.scope_id().with(("system-back", profile.id.as_str())),
                Sense::click(),
            )
            .on_hover_cursor(CursorIcon::PointingHand);
        if back_response.clicked() {
            close_requested = true;
        }
        painter.rect_filled(
            back_rect,
            CornerRadius::same(14),
            Color32::from_rgba_unmultiplied(
                8,
                12,
                20,
                if back_response.hovered() { 178 } else { 115 },
            ),
        );
        painter.rect_stroke(
            back_rect,
            CornerRadius::same(14),
            Stroke::new(1.0, Color32::from_rgba_unmultiplied(255, 255, 255, 46)),
            StrokeKind::Inside,
        );
        painter.galley(
            egui::pos2(
                back_rect.center().x - back_galley.size().x * 0.5,
                back_rect.center().y - back_galley.size().y * 0.5,
            ),
            back_galley,
            Color32::WHITE,
        );

        // Brand logo (or wordmark fallback) + title + meta.
        let locale = self.state.settings.locale.clone();
        let brand_top = back_rect.bottom() + if compact { 18.0 } else { 26.0 };
        let brand_box_h = if compact { 56.0 } else { 78.0 };
        let brand_bottom = brand_top + brand_box_h;
        if let Some(texture) = &logo {
            let tex_size = texture.resolution_vec2();
            let max_w = (container_w * 0.70).min(320.0);
            let scale = (max_w / tex_size.x.max(1.0)).min(brand_box_h / tex_size.y.max(1.0));
            let draw_size = egui::vec2(tex_size.x * scale, tex_size.y * scale);
            let x = if rtl {
                hero_rect.right() - pad_x - draw_size.x
            } else {
                hero_rect.left() + pad_x
            };
            let logo_rect = Rect::from_min_size(
                egui::pos2(x, brand_bottom - draw_size.y),
                draw_size,
            );
            painter.image(
                texture.id(),
                logo_rect,
                Rect::from_min_max(egui::pos2(0.0, 0.0), egui::pos2(1.0, 1.0)),
                Color32::WHITE,
            );
        } else {
            let wordmark = profile.wordmark();
            let galley = painter.layout_no_wrap(
                wordmark,
                FontId::proportional(if compact { 24.0 } else { 30.0 }),
                Color32::WHITE,
            );
            let x = if rtl {
                hero_rect.right() - pad_x - galley.size().x
            } else {
                hero_rect.left() + pad_x
            };
            painter.galley(
                egui::pos2(x, brand_bottom - galley.size().y),
                galley,
                Color32::WHITE,
            );
        }

        let label = profile.display_name(rtl);
        let title_size = (width * 0.042).clamp(30.0, 48.0);
        let title_galley = painter.layout(
            label,
            FontId::proportional(title_size),
            Color32::WHITE,
            container_w,
        );
        let title_top = brand_bottom + if compact { 4.0 } else { 8.0 };
        let title_x = if rtl {
            hero_rect.right() - pad_x - title_galley.size().x
        } else {
            hero_rect.left() + pad_x
        };
        painter.galley(
            egui::pos2(title_x, title_top),
            title_galley.clone(),
            Color32::WHITE,
        );

        let hardware_label = localized_hardware(&locale, &profile.hardware);
        let meta_text = [
            profile.manufacturer.as_str(),
            profile.year.as_str(),
            hardware_label.as_str(),
        ]
        .iter()
        .map(|value| value.trim())
        .filter(|value| !value.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
        let meta_color = Color32::from_rgba_unmultiplied(255, 255, 255, 184);
        let meta_galley = painter.layout(
            meta_text,
            FontId::proportional(14.0),
            meta_color,
            container_w,
        );
        let meta_top = title_top + title_galley.size().y + if compact { 2.0 } else { 4.0 };
        let meta_x = if rtl {
            hero_rect.right() - pad_x - meta_galley.size().x
        } else {
            hero_rect.left() + pad_x
        };
        painter.galley(egui::pos2(meta_x, meta_top), meta_galley, meta_color);

        ui.add_space(14.0);

        // Tabs: info / games / hacks (experimental).
        let tab = self.system_tab;
        let info_label = self.tr("معلومات الجهاز", "System info");
        let games_label = self.tr("كل الألعاب", "All games");
        let hacks_label = self.tr("ROM hacks", "ROM hacks");
        let hacks_badge = self.tr("تجريبي", "Experimental");
        ui.scope(|ui| {
            ui.spacing_mut().item_spacing = egui::vec2(8.0, 8.0);
            ui.horizontal_wrapped(|ui| {
                if paint_system_tab(ui, info_label, None, tab == SystemTab::Info, sys_color, rtl) {
                    requested_tab = Some(SystemTab::Info);
                }
                if paint_system_tab(
                    ui,
                    games_label,
                    None,
                    tab == SystemTab::Games,
                    sys_color,
                    rtl,
                ) {
                    requested_tab = Some(SystemTab::Games);
                }
                if paint_system_tab(
                    ui,
                    hacks_label,
                    Some(hacks_badge),
                    tab == SystemTab::Hacks,
                    sys_color,
                    rtl,
                ) {
                    requested_tab = Some(SystemTab::Hacks);
                }
            });
        });
        ui.add_space(12.0);

        let panel_pad = if compact { 16 } else { 22 };
        egui::Frame::new()
            .fill(look.card)
            .stroke(Stroke::new(1.0, look.border))
            .corner_radius(18.0)
            .inner_margin(egui::Margin::same(panel_pad))
            .show(ui, |ui| {
                ui.set_min_width(ui.available_width());
                let inner_w = ui.available_width();
                match tab {
                    SystemTab::Info => {
                        let localized = profile.description_for(&locale);
                        let description = if localized.trim().is_empty() {
                            self.tr(
                                "لا يوجد وصف متاح لهذا الجهاز.",
                                "No description is available for this system.",
                            )
                            .to_string()
                        } else {
                            localized.to_string()
                        };
                        let desc_max = inner_w.min(88.0 * 7.8).max(240.0);
                        ui.scope(|ui| {
                            ui.set_max_width(desc_max);
                            ui.add(
                                egui::Label::new(
                                    RichText::new(description)
                                        .size(15.5)
                                        .color(theme::current().text),
                                )
                                .wrap(),
                            );
                        });
                        ui.add_space(16.0);

                        let mut facts: Vec<(&str, String)> = Vec::new();
                        if !profile.manufacturer.trim().is_empty() {
                            facts.push((self.tr("المصنّع", "Manufacturer"), profile.manufacturer.clone()));
                        }
                        if !profile.year.trim().is_empty() {
                            facts.push((self.tr("سنة الإصدار", "Release year"), profile.year.clone()));
                        }
                        if !profile.date.trim().is_empty() {
                            facts.push((self.tr("تاريخ الإصدار", "Release date"), profile.date.clone()));
                        }
                        if !profile.hardware.trim().is_empty() {
                            facts.push((
                                self.tr("نوع الجهاز", "Hardware"),
                                localized_hardware(&locale, &profile.hardware),
                            ));
                        }
                        facts.push((
                            self.tr("في مكتبتك", "In your library"),
                            format_number(game_count),
                        ));
                        let gap = 10.0;
                        let columns = (((inner_w + gap) / (150.0 + gap)).floor() as usize)
                            .max(1)
                            .min(facts.len());
                        let fact_w = ((inner_w - gap * (columns.saturating_sub(1) as f32))
                            / columns as f32)
                            .max(110.0);
                        let mut index = 0usize;
                        while index < facts.len() {
                            let end = (index + columns).min(facts.len());
                            ui.horizontal(|ui| {
                                ui.spacing_mut().item_spacing = egui::vec2(gap, 0.0);
                                for (label, value) in &facts[index..end] {
                                    paint_fact_card(ui, fact_w, 64.0, label, value, rtl);
                                }
                            });
                            if end < facts.len() {
                                ui.add_space(gap);
                            }
                            index = end;
                        }
                        ui.add_space(16.0);

                        let read_more = self.tr("اقرأ المزيد", "Read more").to_string();
                        let credit_prefix = self.tr("المعلومات والوسائط:", "Info and media:");
                        let credit_names = "art-book-next-es-de · colorful-simplified-es-de · Emulation General Wiki";
                        ui.horizontal_wrapped(|ui| {
                            let label_w = button_text_width(ui, &read_more);
                            if paint_action_button(
                                ui,
                                &read_more,
                                label_w,
                                ButtonStyle::Primary,
                                sys_color,
                            ) {
                                open_wiki = true;
                            }
                            ui.label(
                                RichText::new(credit_prefix)
                                    .size(10.0)
                                    .color(theme::current().muted),
                            );
                            ui.label(
                                RichText::new(credit_names)
                                    .size(10.0)
                                    .color(theme::current().muted),
                            );
                        });
                    }
                    SystemTab::Games => {
                        ui.horizontal(|ui| {
                            ui.label(
                                RichText::new(self.tr(
                                    "ألعاب الجهاز في مكتبتك",
                                    "Your games for this system",
                                ))
                                .size(16.0)
                                .strong(),
                            );
                            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                let badge_number = format_number(game_count);
                                let badge_word = self.tr("لعبة", "games");
                                pill_badge_count(
                                    ui,
                                    &badge_number,
                                    badge_word,
                                    look.card_hover,
                                    look.text,
                                    rtl,
                                );
                            });
                        });
                        ui.add_space(12.0);
                        if items.is_empty() {
                            egui::Frame::new()
                                .fill(look.bg)
                                .stroke(Stroke::new(1.0, look.border))
                                .corner_radius(12.0)
                                .inner_margin(egui::Margin::symmetric(14, 16))
                                .show(ui, |ui| {
                                    ui.set_min_width(ui.available_width());
                                    ui.label(
                                        RichText::new(self.tr(
                                            "لا توجد ألعاب لهذا الجهاز في مكتبتك بعد.",
                                            "You have no games for this system yet.",
                                        ))
                                        .size(12.0)
                                        .color(look.muted),
                                    );
                                });
                        } else {
                            for index in &items {
                                self.item_row(ui, *index);
                            }
                        }
                        if profile.catalog > 0 {
                            ui.add_space(12.0);
                            ui.separator();
                            ui.add_space(8.0);
                            ui.horizontal_wrapped(|ui| {
                                ui.spacing_mut().item_spacing.x = 5.0;
                                ui.label(RichText::new("▤").size(11.0).color(look.muted));
                                ui.label(
                                    RichText::new(format_number(profile.catalog as usize))
                                        .size(11.0)
                                        .color(look.muted),
                                );
                                ui.label(
                                    RichText::new(self.tr(
                                        "لعبة في الكتالوج · متاحة للاستعراض",
                                        "games in the catalogue · available to browse",
                                    ))
                                    .size(11.0)
                                    .color(look.muted),
                                );
                            });
                        }
                        ui.add_space(14.0);
                        ui.horizontal_wrapped(|ui| {
                            let library_label = self.tr("فتح في المكتبة", "Open in library");
                            let library_w = button_text_width(ui, library_label);
                            if paint_action_button(
                                ui,
                                library_label,
                                library_w,
                                ButtonStyle::Primary,
                                sys_color,
                            ) {
                                open_library = true;
                            }
                            if profile.catalog > 0 {
                                let catalog_label = self
                                    .tr("استعراض كتالوج الجهاز", "Browse system catalogue");
                                let catalog_w = button_text_width(ui, catalog_label);
                                if paint_action_button(
                                    ui,
                                    catalog_label,
                                    catalog_w,
                                    ButtonStyle::Secondary,
                                    sys_color,
                                ) {
                                    open_catalog = true;
                                }
                            }
                        });
                    }
                    SystemTab::Hacks => {
                        ui.add_space(12.0);
                        let hacks_text = self.tr(
                            "هذا القسم تجريبي: سيعرض التعديلات والترجمات\nالمتوافقة مع الجهاز بعد ربط مصدر موثوق.\nحاليًا يمكنك التصفح من الموقع التالي.",
                            "This section is experimental: compatible hacks and translations will appear here once a trusted source is connected. For now, browse ROMhacking.net.",
                        );
                        let hacks_title = self.tr(
                            "تعديلات الألعاب لهذا الجهاز",
                            "ROM hacks for this system",
                        );
                        let soon_label = self.tr("قريبًا", "Coming soon");
                        ui.vertical_centered(|ui| {
                            let (art_rect, _) =
                                ui.allocate_exact_size(egui::vec2(64.0, 64.0), Sense::hover());
                            let p = ui.painter();
                            p.rect_filled(
                                art_rect,
                                CornerRadius::same(20),
                                Color32::from_rgba_unmultiplied(255, 176, 32, 31),
                            );
                            p.text(
                                art_rect.center(),
                                Align2::CENTER_CENTER,
                                "★",
                                FontId::proportional(30.0),
                                Color32::from_rgb(255, 206, 107),
                            );
                            ui.add_space(12.0);
                            pill_badge(
                                ui,
                                hacks_badge,
                                Color32::from_rgba_unmultiplied(255, 176, 32, 41),
                                Color32::from_rgb(255, 206, 107),
                            );
                            ui.add_space(8.0);
                            ui.label(RichText::new(hacks_title).size(18.0).strong());
                            ui.add_space(6.0);
                            centered_wrapped_text(
                                ui,
                                hacks_text,
                                12.5,
                                look.muted,
                                inner_w.min(620.0),
                            );
                            ui.add_space(16.0);
                        });
                        if centered_action_row(
                            ui,
                            inner_w,
                            &[
                                (soon_label, ButtonStyle::Disabled),
                                ("ROMhacking.net", ButtonStyle::Secondary),
                            ],
                            sys_color,
                        ) == Some(1)
                        {
                            open_romhacking = true;
                        }
                        ui.add_space(12.0);
                    }
                }
            });

        if close_requested {
            self.system_open = None;
            self.scroll_to_top = true;
            ui.ctx().request_repaint();
            return;
        }
        if let Some(tab) = requested_tab {
            if tab != self.system_tab {
                self.system_tab = tab;
                self.scroll_to_top = true;
                ui.ctx().request_repaint();
            }
        }
        if open_wiki && !profile.wiki.trim().is_empty() {
            ui.ctx()
                .open_url(egui::OpenUrl::new_tab(profile.wiki.clone()));
        }
        if open_romhacking {
            ui.ctx()
                .open_url(egui::OpenUrl::new_tab(ROMHACKING_URL));
        }
        if open_library {
            self.open_system_library(&profile);
        }
        if open_catalog {
            self.open_system_catalog(&profile);
        }
    }

    fn open_system_library(&mut self, profile: &SystemProfile) {
        let Some(rust_id) = systems_info::rust_id(&profile.id) else {
            return;
        };
        if crate::systems::by_id(rust_id).id == crate::systems::UNKNOWN.id {
            return;
        }
        self.system_filter = Some(rust_id.to_string());
        self.query.clear();
        self.region_filter.clear();
        self.kind_filter = None;
        self.favorites_only = false;
        self.size_min.clear();
        self.size_max.clear();
        self.visible_count = 60;
        self.system_open = None;
        self.view = View::Library;
        self.scroll_to_top = true;
        self.notify(format!(
            "{} {}",
            self.tr("عرض ألعاب", "Showing games for"),
            profile.display_name(self.rtl())
        ));
    }

    fn open_system_catalog(&mut self, profile: &SystemProfile) {
        self.classics_platforms = profile.classic_platforms.clone();
        self.classics_query.clear();
        self.classics_developer.clear();
        self.classics_publisher.clear();
        self.classics_page = 0;
        self.classics_filtered.clear();
        self.system_open = None;
        self.view = View::Classics;
        self.scroll_to_top = true;
    }
}

// ---------------------------------------------------------------------------
// Stateless painting helpers
// ---------------------------------------------------------------------------

fn localized_hardware(locale: &str, value: &str) -> String {
    let raw = value.trim();
    if raw.is_empty() {
        return String::new();
    }
    let key = raw.to_ascii_lowercase();
    let (ar, fr, es) = match key.as_str() {
        "console" => ("جهاز منزلي", "Console de salon", "Consola de sobremesa"),
        "portable" | "handheld" => ("جهاز محمول", "Portable", "Portátil"),
        "computer" => ("حاسوب", "Ordinateur", "Computadora"),
        "arcade" => ("أركيد", "Arcade", "Arcade"),
        "peripheral" => ("ملحق", "Périphérique", "Periférico"),
        "os" => ("نظام تشغيل", "Système d'exploitation", "Sistema operativo"),
        "engine" => ("محرك ألعاب", "Moteur de jeu", "Motor de juegos"),
        "emulator" => ("محاكي", "Émulateur", "Emulador"),
        "folder" => ("مجلد", "Dossier", "Carpeta"),
        "collection" => ("مجموعة", "Collection", "Colección"),
        _ => return raw.to_string(),
    };
    match locale {
        "ar" => ar,
        "fr" => fr,
        "es" => es,
        _ => raw,
    }
    .to_string()
}

fn format_number(value: usize) -> String {
    let digits = value.to_string();
    let mut out = String::with_capacity(digits.len() + digits.len() / 3);
    for (index, ch) in digits.chars().enumerate() {
        if index > 0 && (digits.len() - index) % 3 == 0 {
            out.push(',');
        }
        out.push(ch);
    }
    out
}

fn mix(a: Color32, b: Color32, t: f32) -> Color32 {
    let t = t.clamp(0.0, 1.0);
    let lerp = |x: u8, y: u8| -> u8 {
        (x as f32 + (y as f32 - x as f32) * t).round().clamp(0.0, 255.0) as u8
    };
    Color32::from_rgba_premultiplied(
        lerp(a.r(), b.r()),
        lerp(a.g(), b.g()),
        lerp(a.b(), b.b()),
        lerp(a.a(), b.a()),
    )
}

fn sample_stops(stops: &[(f32, Color32)], t: f32) -> Color32 {
    if stops.is_empty() {
        return Color32::TRANSPARENT;
    }
    if t <= stops[0].0 {
        return stops[0].1;
    }
    for pair in stops.windows(2) {
        let (t0, c0) = pair[0];
        let (t1, c1) = pair[1];
        if t <= t1 {
            let span = t1 - t0;
            let local = if span.abs() < 0.0001 {
                0.0
            } else {
                (t - t0) / span
            };
            return mix(c0, c1, local);
        }
    }
    stops
        .last()
        .map(|(_, color)| *color)
        .unwrap_or(Color32::TRANSPARENT)
}

/// Rounded-rectangle gradient built as a small triangle mesh, so the shade
/// follows the card/hero corners without square overlays.
fn paint_rounded_shade(
    painter: &egui::Painter,
    rect: Rect,
    radius: f32,
    stops: &[(f32, Color32)],
) {
    let height = rect.height();
    let width = rect.width();
    if height <= 0.0 || width <= 0.0 || stops.is_empty() {
        return;
    }
    let radius = radius.min(width * 0.5).min(height * 0.5).max(0.0);
    let mut rows: Vec<f32> = Vec::with_capacity(18 + stops.len());
    let steps = 6;
    for step in 0..=steps {
        let theta = (step as f32 / steps as f32) * std::f32::consts::FRAC_PI_2;
        let dy = radius * (1.0 - theta.cos());
        rows.push(dy);
        rows.push(height - dy);
    }
    for (t, _) in stops {
        rows.push(t.clamp(0.0, 1.0) * height);
    }
    rows.push(height);
    rows.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    rows.dedup_by(|a, b| (*a - *b).abs() < 0.25);

    let color_at = |y: f32| sample_stops(stops, (y / height).clamp(0.0, 1.0));
    let inset_at = |y: f32| -> f32 {
        if radius <= 0.0 {
            return 0.0;
        }
        if y < radius {
            let dy = radius - y;
            radius - (radius * radius - dy * dy).max(0.0).sqrt()
        } else if y > height - radius {
            let dy = y - (height - radius);
            radius - (radius * radius - dy * dy).max(0.0).sqrt()
        } else {
            0.0
        }
    };

    let mut mesh = egui::Mesh::default();
    for (index, y_local) in rows.iter().enumerate() {
        let y = rect.top() + *y_local;
        let inset = inset_at(*y_local);
        let color = color_at(*y_local);
        mesh.colored_vertex(egui::pos2(rect.left() + inset, y), color);
        mesh.colored_vertex(egui::pos2(rect.right() - inset, y), color);
        if index > 0 {
            let prev = 2 * (index as u32 - 1);
            let cur = 2 * (index as u32);
            mesh.add_triangle(prev, prev + 1, cur);
            mesh.add_triangle(prev + 1, cur + 1, cur);
        }
    }
    painter.add(egui::Shape::mesh(mesh));
}

/// Cover-fit UV crop for a texture drawn into `rect`.
fn cover_uv(texture_size: Vec2, rect: Rect) -> Rect {
    let tex_aspect = (texture_size.x / texture_size.y.max(1.0)).max(0.0001);
    let target_aspect = (rect.width() / rect.height().max(1.0)).max(0.0001);
    let (u_w, v_h) = if target_aspect >= tex_aspect {
        (1.0, (tex_aspect / target_aspect).clamp(0.0001, 1.0))
    } else {
        ((target_aspect / tex_aspect).clamp(0.0001, 1.0), 1.0)
    };
    let u0 = (1.0 - u_w) * 0.5;
    let v0 = (1.0 - v_h) * 0.5;
    Rect::from_min_max(egui::pos2(u0, v0), egui::pos2(u0 + u_w, v0 + v_h))
}

fn paint_cover_texture(
    painter: &egui::Painter,
    rect: Rect,
    radius: u8,
    texture: &egui::TextureHandle,
    tint: Color32,
) {
    let uv = cover_uv(texture.resolution_vec2(), rect);
    painter.add(
        egui::epaint::RectShape::filled(rect, CornerRadius::same(radius), tint)
            .with_texture(texture.id(), uv),
    );
}

fn pill_badge(ui: &mut egui::Ui, text: &str, fill: Color32, color: Color32) {
    let galley = ui.painter().layout_no_wrap(
        text.to_string(),
        FontId::proportional(10.0),
        color,
    );
    let width = galley.size().x + 18.0;
    let height = (galley.size().y + 6.0).max(18.0);
    let (rect, _) = ui.allocate_exact_size(egui::vec2(width, height), Sense::hover());
    let painter = ui.painter();
    painter.rect_filled(rect, CornerRadius::same(10), fill);
    painter.galley(
        egui::pos2(
            rect.center().x - galley.size().x * 0.5,
            rect.center().y - galley.size().y * 0.5,
        ),
        galley,
        color,
    );
}

/// Pill with a number and a word kept as two separate text runs, so the digits
/// are never reordered inside an Arabic run (egui has no bidi algorithm).
fn pill_badge_count(
    ui: &mut egui::Ui,
    number: &str,
    word: &str,
    fill: Color32,
    color: Color32,
    rtl: bool,
) {
    let number_galley = ui.painter().layout_no_wrap(
        number.to_string(),
        FontId::proportional(10.0),
        color,
    );
    let word_galley = ui.painter().layout_no_wrap(
        word.to_string(),
        FontId::proportional(10.0),
        color,
    );
    let gap = 4.0;
    let width = number_galley.size().x + gap + word_galley.size().x + 18.0;
    let height = (number_galley.size().y.max(word_galley.size().y) + 6.0).max(18.0);
    let (rect, _) = ui.allocate_exact_size(egui::vec2(width, height), Sense::hover());
    let painter = ui.painter();
    painter.rect_filled(rect, CornerRadius::same(10), fill);
    let center_y = rect.center().y;
    let (number_x, word_x) = if rtl {
        let number_x = rect.right() - 9.0 - number_galley.size().x;
        (number_x, number_x - gap - word_galley.size().x)
    } else {
        let number_x = rect.left() + 9.0;
        (number_x, number_x + number_galley.size().x + gap)
    };
    painter.galley(
        egui::pos2(number_x, center_y - number_galley.size().y * 0.5),
        number_galley,
        color,
    );
    painter.galley(
        egui::pos2(word_x, center_y - word_galley.size().y * 0.5),
        word_galley,
        color,
    );
}

/// Picks a readable foreground for a filled button (white on dark system
/// colours, deep navy on bright ones).
fn readable_on(background: Color32) -> Color32 {
    fn linear(value: u8) -> f32 {
        let c = value as f32 / 255.0;
        if c <= 0.03928 {
            c / 12.92
        } else {
            ((c + 0.055) / 1.055).powf(2.4)
        }
    }
    let luminance = 0.2126 * linear(background.r())
        + 0.7152 * linear(background.g())
        + 0.0722 * linear(background.b());
    if luminance > 0.42 {
        Color32::from_rgb(7, 16, 24)
    } else {
        Color32::WHITE
    }
}

fn button_text_width(ui: &egui::Ui, label: &str) -> f32 {
    ui.painter()
        .layout_no_wrap(
            label.to_string(),
            FontId::proportional(12.0),
            Color32::WHITE,
        )
        .size()
        .x
        + 26.0
}

fn paint_action_button(
    ui: &mut egui::Ui,
    label: &str,
    width: f32,
    style: ButtonStyle,
    sys_color: Color32,
) -> bool {
    let enabled = !matches!(style, ButtonStyle::Disabled);
    let (rect, response) = ui.allocate_exact_size(
        egui::vec2(width, 32.0),
        if enabled {
            Sense::click()
        } else {
            Sense::hover()
        },
    );
    let response = if enabled {
        response.on_hover_cursor(CursorIcon::PointingHand)
    } else {
        response
    };
    let hovered = enabled && response.hovered();
    let look = theme::current();
    let (fill, stroke, text_color) = match style {
        ButtonStyle::Primary => {
            let fill = if hovered {
                mix(sys_color, Color32::WHITE, 0.18)
            } else {
                sys_color
            };
            (fill, sys_color, readable_on(fill))
        }
        ButtonStyle::Secondary => (
            if hovered {
                look.card_hover
            } else {
                look.card
            },
            if hovered {
                mix(sys_color, look.border, 0.45)
            } else {
                look.border
            },
            look.text,
        ),
        ButtonStyle::Disabled => (look.card, look.border, look.muted),
    };
    let painter = ui.painter();
    painter.rect_filled(rect, CornerRadius::same(9), fill);
    painter.rect_stroke(
        rect,
        CornerRadius::same(9),
        Stroke::new(1.0, stroke),
        StrokeKind::Inside,
    );
    let galley = painter.layout_no_wrap(label.to_string(), FontId::proportional(12.0), text_color);
    painter.galley(
        egui::pos2(
            rect.center().x - galley.size().x * 0.5,
            rect.center().y - galley.size().y * 0.5,
        ),
        galley,
        text_color,
    );
    response.clicked()
}

fn centered_action_row(
    ui: &mut egui::Ui,
    inner_width: f32,
    buttons: &[(&str, ButtonStyle)],
    sys_color: Color32,
) -> Option<usize> {
    if buttons.is_empty() {
        return None;
    }
    let gap = 10.0;
    let widths: Vec<f32> = buttons
        .iter()
        .map(|(label, _)| button_text_width(ui, label))
        .collect();
    let total = widths.iter().sum::<f32>() + gap * (buttons.len().saturating_sub(1) as f32);
    let offset = ((inner_width - total) * 0.5 - gap).max(0.0);
    let mut clicked = None;
    ui.horizontal(|ui| {
        ui.spacing_mut().item_spacing.x = gap;
        if offset > 0.0 {
            ui.add_space(offset);
        }
        for (index, (label, style)) in buttons.iter().enumerate() {
            if paint_action_button(ui, label, widths[index], *style, sys_color) {
                clicked = Some(index);
            }
        }
    });
    clicked
}

fn centered_wrapped_text(
    ui: &mut egui::Ui,
    text: &str,
    size: f32,
    color: Color32,
    max_width: f32,
) {
    let wrap = max_width.min(ui.available_width()).max(120.0);
    let galley = ui
        .painter()
        .layout(text.to_string(), FontId::proportional(size), color, wrap);
    let height = galley.size().y;
    let (rect, _) = ui.allocate_exact_size(
        egui::vec2(ui.available_width(), height),
        Sense::hover(),
    );
    let x = rect.center().x - galley.size().x * 0.5;
    ui.painter()
        .galley(egui::pos2(x, rect.top()), galley, color);
}

fn paint_system_tab(
    ui: &mut egui::Ui,
    label: &str,
    badge: Option<&str>,
    active: bool,
    sys_color: Color32,
    rtl: bool,
) -> bool {
    let look = theme::current();
    let text_color = if active { Color32::WHITE } else { look.text };
    let galley = ui.painter().layout_no_wrap(
        label.to_string(),
        FontId::proportional(13.0),
        text_color,
    );
    let badge_color = Color32::from_rgb(255, 206, 107);
    let badge_galley = badge.map(|text| {
        ui.painter().layout_no_wrap(
            text.to_string(),
            FontId::proportional(10.5),
            badge_color,
        )
    });
    let text_w = galley.size().x;
    let text_h = galley.size().y;
    let badge_w = badge_galley
        .as_ref()
        .map(|galley| galley.size().x + 12.0)
        .unwrap_or(0.0);
    let badge_h = badge_galley
        .as_ref()
        .map(|galley| galley.size().y + 4.0)
        .unwrap_or(0.0);
    let gap = if badge.is_some() { 8.0 } else { 0.0 };
    let width = 36.0 + text_w + gap + badge_w;
    let height = 42.0;
    let (rect, response) = ui.allocate_exact_size(egui::vec2(width, height), Sense::click());
    let response = response.on_hover_cursor(CursorIcon::PointingHand);
    let hovered = response.hovered();

    let fill = if active {
        mix(sys_color, look.card, 0.8)
    } else if hovered {
        look.card_hover
    } else {
        look.card
    };
    let stroke_color = if active {
        mix(sys_color, Color32::WHITE, 0.15)
    } else if hovered {
        mix(sys_color, look.border, 0.45)
    } else {
        look.border
    };
    let painter = ui.painter();
    painter.rect_filled(rect, CornerRadius::same(21), fill);
    painter.rect_stroke(
        rect,
        CornerRadius::same(21),
        Stroke::new(1.0, stroke_color),
        StrokeKind::Inside,
    );
    let text_y = rect.center().y - text_h * 0.5;
    let text_x = if rtl {
        rect.right() - 18.0 - text_w
    } else {
        rect.left() + 18.0
    };
    painter.galley(egui::pos2(text_x, text_y), galley, text_color);
    if let Some(badge_galley) = badge_galley {
        let badge_x = if rtl {
            text_x - gap - badge_w
        } else {
            text_x + text_w + gap
        };
        let badge_rect = Rect::from_min_size(
            egui::pos2(badge_x, rect.center().y - badge_h * 0.5),
            egui::vec2(badge_w, badge_h),
        );
        painter.rect_filled(
            badge_rect,
            CornerRadius::same(8),
            Color32::from_rgba_unmultiplied(255, 176, 32, 41),
        );
        painter.rect_stroke(
            badge_rect,
            CornerRadius::same(8),
            Stroke::new(1.0, Color32::from_rgba_unmultiplied(255, 176, 32, 89)),
            StrokeKind::Inside,
        );
        painter.galley(
            egui::pos2(
                badge_rect.center().x - badge_galley.size().x * 0.5,
                badge_rect.center().y - badge_galley.size().y * 0.5,
            ),
            badge_galley,
            badge_color,
        );
    }
    response.clicked()
}

fn paint_fact_card(
    ui: &mut egui::Ui,
    width: f32,
    height: f32,
    label: &str,
    value: &str,
    rtl: bool,
) {
    let (rect, _) = ui.allocate_exact_size(egui::vec2(width, height), Sense::hover());
    let look = theme::current();
    let painter = ui.painter();
    painter.rect_filled(
        rect,
        CornerRadius::same(12),
        Color32::from_rgba_unmultiplied(look.bg.r(), look.bg.g(), look.bg.b(), 165),
    );
    painter.rect_stroke(
        rect,
        CornerRadius::same(12),
        Stroke::new(
            1.0,
            Color32::from_rgba_unmultiplied(look.border.r(), look.border.g(), look.border.b(), 140),
        ),
        StrokeKind::Inside,
    );
    let anchor = if rtl {
        Align2::RIGHT_CENTER
    } else {
        Align2::LEFT_CENTER
    };
    let x = if rtl {
        rect.right() - 16.0
    } else {
        rect.left() + 16.0
    };
    painter.text(
        egui::pos2(x, rect.center().y - 10.5),
        anchor,
        label,
        FontId::proportional(11.5),
        look.muted,
    );
    let value_galley = painter.layout(
        value.to_string(),
        FontId::proportional(14.5),
        look.text,
        (width - 32.0).max(40.0),
    );
    let value_x = if rtl {
        rect.right() - 16.0 - value_galley.size().x
    } else {
        rect.left() + 16.0
    };
    painter.galley(
        egui::pos2(value_x, rect.center().y + 8.0),
        value_galley,
        look.text,
    );
}

#[allow(clippy::too_many_arguments)]
fn paint_system_card(
    ui: &mut egui::Ui,
    profile: &SystemProfile,
    count: usize,
    width: f32,
    height: f32,
    rtl: bool,
    compact: bool,
    empty_label: &str,
    background: Option<egui::TextureHandle>,
    image: Option<egui::TextureHandle>,
    logo: Option<egui::TextureHandle>,
) -> bool {
    let (rect, response) = ui.allocate_exact_size(
        egui::vec2(width, height),
        Sense::click(),
    );
    let response = response.on_hover_cursor(CursorIcon::PointingHand);
    let hovered = response.hovered();
    let (r, g, b) = profile.color_rgb();
    let sys_color = Color32::from_rgb(r, g, b);
    let radius = 22u8;
    let corner = CornerRadius::same(radius);
    let look = theme::current();
    let base_painter = ui.painter().with_clip_rect(rect);

    base_painter.rect_filled(rect, corner, Color32::from_rgb(13, 18, 26));
    if let Some(texture) = &background {
        let alpha = if hovered { 163 } else { 128 };
        paint_cover_texture(
            &base_painter,
            rect,
            radius,
            texture,
            Color32::from_rgba_unmultiplied(255, 255, 255, alpha),
        );
    }
    paint_rounded_shade(
        &base_painter,
        rect,
        radius as f32,
        &[
            (0.0, Color32::from_rgba_unmultiplied(4, 7, 12, 20)),
            (0.52, Color32::from_rgba_unmultiplied(4, 7, 12, 148)),
            (1.0, Color32::from_rgba_unmultiplied(4, 7, 12, 240)),
        ],
    );

    let full_uv = Rect::from_min_max(egui::pos2(0.0, 0.0), egui::pos2(1.0, 1.0));

    // Device image hangs off the inline-end / bottom corner, clipped by the card.
    if let Some(texture) = &image {
        let tex_size = texture.resolution_vec2();
        let img_w = width * if compact { 0.66 } else { 0.72 };
        let img_h = img_w * (tex_size.y / tex_size.x.max(1.0));
        let x = if rtl {
            rect.left() - width * 0.06
        } else {
            rect.right() + width * 0.06 - img_w
        };
        let y = rect.bottom() + height * 0.07 - img_h;
        let img_rect = Rect::from_min_size(egui::pos2(x, y), egui::vec2(img_w, img_h));
        base_painter.image(
            texture.id(),
            img_rect,
            full_uv,
            Color32::from_white_alpha(242),
        );
    }

    let pad = if compact { 14.0 } else { 18.0 };
    let meta_color = Color32::from_rgba_unmultiplied(255, 255, 255, 185);
    let mut meta_parts: Vec<&str> = Vec::new();
    let maker = if !profile.manufacturer.trim().is_empty() {
        profile.manufacturer.as_str()
    } else {
        profile.family.as_str()
    };
    if !maker.trim().is_empty() {
        meta_parts.push(maker);
    }
    if !profile.year.trim().is_empty() {
        meta_parts.push(profile.year.as_str());
    }
    let meta_text = meta_parts.join(" · ");
    let meta_galley = base_painter.layout_no_wrap(
        meta_text,
        FontId::proportional(if compact { 11.5 } else { 12.5 }),
        meta_color,
    );
    let meta_bottom = rect.bottom() - pad;
    let meta_top = meta_bottom - meta_galley.size().y;
    let meta_x = if rtl {
        rect.right() - pad - meta_galley.size().x
    } else {
        rect.left() + pad
    };
    base_painter.galley(
        egui::pos2(meta_x, meta_top),
        meta_galley,
        meta_color,
    );

    let logo_bottom = meta_top - 6.0;
    let max_logo_w = width * 0.84;
    let max_logo_h = if compact { 30.0 } else { 42.0 };
    if let Some(texture) = &logo {
        let tex_size = texture.resolution_vec2();
        let scale = (max_logo_w / tex_size.x.max(1.0)).min(max_logo_h / tex_size.y.max(1.0));
        let draw_size = egui::vec2(tex_size.x * scale, tex_size.y * scale);
        let x = if rtl {
            rect.right() - pad - draw_size.x
        } else {
            rect.left() + pad
        };
        let logo_rect = Rect::from_min_size(
            egui::pos2(x, logo_bottom - draw_size.y),
            draw_size,
        );
        base_painter.image(texture.id(), logo_rect, full_uv, Color32::WHITE);
    } else {
        let wordmark = profile.wordmark();
        let galley = base_painter.layout_no_wrap(
            wordmark,
            FontId::proportional(if compact { 20.0 } else { 24.0 }),
            Color32::WHITE,
        );
        let x = if rtl {
            rect.right() - pad - galley.size().x
        } else {
            rect.left() + pad
        };
        base_painter.galley(
            egui::pos2(x, logo_bottom - galley.size().y),
            galley,
            Color32::WHITE,
        );
    }

    // Count pill at the top-start corner.
    let badge_text = if count > 0 {
        format_number(count)
    } else {
        empty_label.to_string()
    };
    let badge_text_color = Color32::from_rgb(7, 16, 24);
    let badge_galley = base_painter.layout_no_wrap(
        badge_text,
        FontId::proportional(10.0),
        badge_text_color,
    );
    let badge_w = badge_galley.size().x + 16.6;
    let badge_h = (badge_galley.size().y + 6.0).max(18.0);
    let badge_x = if rtl {
        rect.right() - 10.0 - badge_w
    } else {
        rect.left() + 10.0
    };
    let badge_rect = Rect::from_min_size(
        egui::pos2(badge_x, rect.top() + 10.0),
        egui::vec2(badge_w, badge_h),
    );
    let badge_fill = mix(sys_color, Color32::WHITE, 0.22);
    base_painter.rect_filled(badge_rect, CornerRadius::same(9), badge_fill);
    base_painter.galley(
        egui::pos2(
            badge_rect.center().x - badge_galley.size().x * 0.5,
            badge_rect.center().y - badge_galley.size().y * 0.5,
        ),
        badge_galley,
        badge_text_color,
    );

    // Border on top of the clipped content.
    let border_color = if hovered {
        mix(sys_color, Color32::WHITE, 0.12)
    } else {
        Color32::from_rgba_unmultiplied(
            look.border.r(),
            look.border.g(),
            look.border.b(),
            178,
        )
    };
    base_painter.rect_stroke(
        rect,
        corner,
        Stroke::new(if hovered { 1.5 } else { 1.0 }, border_color),
        StrokeKind::Inside,
    );

    response.clicked()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn number_format_groups_thousands() {
        assert_eq!(format_number(0), "0");
        assert_eq!(format_number(7), "7");
        assert_eq!(format_number(1234), "1,234");
        assert_eq!(format_number(189750), "189,750");
    }

    #[test]
    fn cover_uv_crops_the_longer_axis() {
        let square = Rect::from_min_size(egui::pos2(0.0, 0.0), egui::vec2(100.0, 100.0));
        let wide_texture = cover_uv(egui::vec2(200.0, 100.0), square);
        assert!((wide_texture.width() - 0.5).abs() < 0.001);
        assert!((wide_texture.height() - 1.0).abs() < 0.001);
        assert!((wide_texture.center().x - 0.5).abs() < 0.001);

        let wide_rect = Rect::from_min_size(egui::pos2(0.0, 0.0), egui::vec2(400.0, 100.0));
        let square_texture = cover_uv(egui::vec2(100.0, 100.0), wide_rect);
        assert!((square_texture.width() - 1.0).abs() < 0.001);
        assert!((square_texture.height() - 0.25).abs() < 0.001);
    }

    #[test]
    fn button_foreground_flips_for_bright_system_colours() {
        assert_eq!(readable_on(Color32::from_rgb(196, 61, 65)), Color32::WHITE);
        assert_eq!(
            readable_on(Color32::from_rgb(255, 230, 120)),
            Color32::from_rgb(7, 16, 24)
        );
    }

    #[test]
    fn color_stops_interpolate_endpoints() {
        let stops = [
            (0.0, Color32::from_rgba_unmultiplied(0, 0, 0, 0)),
            (1.0, Color32::from_rgba_unmultiplied(255, 255, 255, 255)),
        ];
        assert_eq!(sample_stops(&stops, 0.0), stops[0].1);
        assert_eq!(sample_stops(&stops, 1.0), stops[1].1);
        let mid = sample_stops(&stops, 0.5);
        assert!((mid.r() as i32 - 128).abs() <= 1);
    }
}
