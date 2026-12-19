/// The four appearance themes: the original ROM Shelf shell, Google's
/// Material 3, Microsoft's Windows 11 (Fluent/Mica) and Apple's Liquid Glass.

use eframe::egui::{self, Color32, CornerRadius, Stroke, Visuals};

use std::sync::atomic::{AtomicU8, Ordering};

static CURRENT: AtomicU8 = AtomicU8::new(0);

pub fn set_current(theme: AppTheme) {
    CURRENT.store(theme as u8, Ordering::Relaxed);
}

pub fn current_theme() -> AppTheme {
    match CURRENT.load(Ordering::Relaxed) {
        1 => AppTheme::Material3,
        2 => AppTheme::Windows11,
        3 => AppTheme::LiquidGlass,
        _ => AppTheme::RomShelf,
    }
}

/// The active theme, read by widgets that do not have access to the app struct.
pub fn current() -> ThemeSpec {
    spec(current_theme())
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum AppTheme {
    #[default]
    RomShelf,
    Material3,
    Windows11,
    LiquidGlass,
}

impl AppTheme {
    pub const ALL: [AppTheme; 4] = [
        AppTheme::RomShelf,
        AppTheme::Material3,
        AppTheme::Windows11,
        AppTheme::LiquidGlass,
    ];

    pub fn id(self) -> &'static str {
        match self {
            AppTheme::RomShelf => "romshelf",
            AppTheme::Material3 => "material3",
            AppTheme::Windows11 => "windows11",
            AppTheme::LiquidGlass => "liquidglass",
        }
    }

    pub fn from_setting(value: &str) -> Self {
        match value.trim().to_ascii_lowercase().as_str() {
            "material3" | "material" | "m3" | "light" => AppTheme::Material3,
            "windows11" | "windows" | "fluent" => AppTheme::Windows11,
            "liquidglass" | "glass" | "liquid" => AppTheme::LiquidGlass,
            _ => AppTheme::RomShelf,
        }
    }

    pub fn name(self, rtl: bool) -> &'static str {
        match (self, rtl) {
            (AppTheme::RomShelf, true) => "ROM Shelf",
            (AppTheme::RomShelf, false) => "ROM Shelf",
            (AppTheme::Material3, true) => "Material 3",
            (AppTheme::Material3, false) => "Material 3",
            (AppTheme::Windows11, true) => "ويندوز 11",
            (AppTheme::Windows11, false) => "Windows 11",
            (AppTheme::LiquidGlass, true) => "الزجاج السائل",
            (AppTheme::LiquidGlass, false) => "Liquid Glass",
        }
    }

    pub fn description(self, rtl: bool) -> &'static str {
        match (self, rtl) {
            (AppTheme::RomShelf, true) => "الواجهة الحالية: داكنة هادئة بلمسة زرقاء",
            (AppTheme::RomShelf, false) => "The current shell: calm dark navy with blue",
            (AppTheme::Material3, true) => "أسطح لونية وحواف 16 وبنفسجي Google",
            (AppTheme::Material3, false) => "Tonal surfaces, 16px corners, Google purple",
            (AppTheme::Windows11, true) => "Mica ناعم وحدود رقيقة ولون Azure",
            (AppTheme::Windows11, false) => "Soft Mica, crisp borders, Azure accent",
            (AppTheme::LiquidGlass, true) => "زجاج شفاف فوق تدرّج ملوّن",
            (AppTheme::LiquidGlass, false) => "Translucent glass over a color gradient",
        }
    }

    pub fn next(self) -> Self {
        let index = Self::ALL
            .iter()
            .position(|theme| *theme == self)
            .unwrap_or(0);
        Self::ALL[(index + 1) % Self::ALL.len()]
    }
}

#[derive(Clone, Copy, Debug)]
pub struct ThemeSpec {
    pub theme: AppTheme,
    pub dark: bool,
    /// Page background, or the top color of the gradient.
    pub bg: Color32,
    /// Bottom color when the theme paints a gradient backdrop.
    pub bg_alt: Option<Color32>,
    /// Panels and top/bottom bars (may carry alpha for glass).
    pub panel: Color32,
    pub sidebar: Color32,
    pub card: Color32,
    pub card_hover: Color32,
    pub border: Color32,
    pub accent: Color32,
    pub accent_soft: Color32,
    pub text: Color32,
    pub muted: Color32,
    pub subtle: Color32,
    pub danger: Color32,
    pub warning: Color32,
    pub success: Color32,
    pub radius: u8,
    pub card_radius: u8,
    pub button_radius: u8,
    pub heading_size: f32,
    pub page_title_size: f32,
    pub body_size: f32,
    pub spacing: f32,
    pub button_height: f32,
}

pub fn spec(theme: AppTheme) -> ThemeSpec {
    match theme {
        AppTheme::RomShelf => ThemeSpec {
            theme,
            dark: true,
            bg: Color32::from_rgb(14, 17, 23),
            bg_alt: None,
            panel: Color32::from_rgb(16, 19, 25),
            sidebar: Color32::from_rgb(20, 23, 30),
            card: Color32::from_rgb(27, 31, 40),
            card_hover: Color32::from_rgb(38, 46, 62),
            border: Color32::from_rgb(42, 48, 60),
            accent: Color32::from_rgb(110, 168, 255),
            accent_soft: Color32::from_rgb(38, 62, 102),
            text: Color32::from_rgb(232, 234, 240),
            muted: Color32::from_rgb(150, 156, 170),
            subtle: Color32::from_rgb(120, 126, 140),
            danger: Color32::from_rgb(230, 120, 120),
            warning: Color32::from_rgb(240, 190, 90),
            success: Color32::from_rgb(110, 200, 140),
            radius: 10,
            card_radius: 12,
            button_radius: 9,
            heading_size: 18.0,
            page_title_size: 26.0,
            body_size: 13.0,
            spacing: 8.0,
            button_height: 36.0,
        },
        AppTheme::Material3 => ThemeSpec {
            theme,
            dark: true,
            bg: Color32::from_rgb(20, 18, 24),
            bg_alt: None,
            panel: Color32::from_rgb(29, 27, 34),
            sidebar: Color32::from_rgb(33, 31, 38),
            card: Color32::from_rgb(43, 41, 49),
            card_hover: Color32::from_rgb(74, 68, 88),
            border: Color32::from_rgb(73, 69, 79),
            accent: Color32::from_rgb(208, 188, 255),
            accent_soft: Color32::from_rgb(74, 68, 88),
            text: Color32::from_rgb(230, 224, 233),
            muted: Color32::from_rgb(202, 196, 208),
            subtle: Color32::from_rgb(147, 143, 153),
            danger: Color32::from_rgb(242, 184, 181),
            warning: Color32::from_rgb(240, 219, 120),
            success: Color32::from_rgb(180, 220, 160),
            radius: 16,
            card_radius: 16,
            button_radius: 20,
            heading_size: 20.0,
            page_title_size: 28.0,
            body_size: 14.0,
            spacing: 10.0,
            button_height: 40.0,
        },
        AppTheme::Windows11 => ThemeSpec {
            theme,
            dark: true,
            bg: Color32::from_rgb(32, 32, 32),
            bg_alt: None,
            panel: Color32::from_rgb(43, 43, 43),
            sidebar: Color32::from_rgb(39, 39, 39),
            card: Color32::from_rgb(50, 50, 50),
            card_hover: Color32::from_rgb(62, 62, 62),
            border: Color32::from_rgb(68, 68, 68),
            accent: Color32::from_rgb(96, 205, 255),
            accent_soft: Color32::from_rgb(28, 62, 84),
            text: Color32::from_rgb(245, 245, 245),
            muted: Color32::from_rgb(190, 190, 190),
            subtle: Color32::from_rgb(140, 140, 140),
            danger: Color32::from_rgb(255, 153, 153),
            warning: Color32::from_rgb(255, 214, 120),
            success: Color32::from_rgb(138, 220, 160),
            radius: 8,
            card_radius: 8,
            button_radius: 4,
            heading_size: 18.0,
            page_title_size: 25.0,
            body_size: 13.0,
            spacing: 7.0,
            button_height: 34.0,
        },
        AppTheme::LiquidGlass => ThemeSpec {
            theme,
            dark: true,
            bg: Color32::from_rgb(16, 24, 40),
            bg_alt: Some(Color32::from_rgb(38, 20, 56)),
            panel: Color32::from_rgba_unmultiplied(255, 255, 255, 18),
            sidebar: Color32::from_rgba_unmultiplied(255, 255, 255, 12),
            card: Color32::from_rgba_unmultiplied(255, 255, 255, 26),
            card_hover: Color32::from_rgba_unmultiplied(255, 255, 255, 44),
            border: Color32::from_rgba_unmultiplied(255, 255, 255, 60),
            accent: Color32::from_rgb(125, 211, 252),
            accent_soft: Color32::from_rgba_unmultiplied(125, 211, 252, 48),
            text: Color32::from_rgb(248, 250, 255),
            muted: Color32::from_rgba_unmultiplied(255, 255, 255, 170),
            subtle: Color32::from_rgba_unmultiplied(255, 255, 255, 130),
            danger: Color32::from_rgb(255, 150, 170),
            warning: Color32::from_rgb(255, 220, 150),
            success: Color32::from_rgb(150, 240, 200),
            radius: 22,
            card_radius: 24,
            button_radius: 18,
            heading_size: 20.0,
            page_title_size: 28.0,
            body_size: 14.0,
            spacing: 10.0,
            button_height: 40.0,
        },
    }
}

pub fn apply(ctx: &egui::Context, theme: AppTheme) {
    set_current(theme);
    let t = spec(theme);
    let mut visuals = if t.dark {
        Visuals::dark()
    } else {
        Visuals::light()
    };
    visuals.panel_fill = t.panel;
    visuals.window_fill = t.panel;
    visuals.faint_bg_color = t.card;
    visuals.extreme_bg_color = t.bg;
    visuals.override_text_color = Some(t.text);
    visuals.hyperlink_color = t.accent;
    visuals.warn_fg_color = t.warning;
    visuals.error_fg_color = t.danger;
    visuals.selection.bg_fill = t.accent_soft;
    visuals.selection.stroke = Stroke::new(1.0, t.accent);
    visuals.window_stroke = Stroke::new(1.0, t.border);

    let widget = |fill: Color32, text: Color32, border: Color32| egui::style::WidgetVisuals {
        bg_fill: fill,
        weak_bg_fill: fill,
        bg_stroke: Stroke::new(1.0, border),
        corner_radius: CornerRadius::same(t.button_radius),
        fg_stroke: Stroke::new(1.0, text),
        expansion: 0.0,
    };
    visuals.widgets.noninteractive = widget(Color32::TRANSPARENT, t.muted, Color32::TRANSPARENT);
    visuals.widgets.inactive = widget(t.card, t.text, t.border);
    visuals.widgets.hovered = widget(t.card_hover, t.text, t.accent);
    visuals.widgets.active = widget(t.accent_soft, t.text, t.accent);
    visuals.widgets.open = widget(t.card_hover, t.text, t.border);

    ctx.all_styles_mut(|style| {
        style.visuals = visuals.clone();
        style.spacing.item_spacing = egui::vec2(t.spacing, t.spacing);
        style.spacing.button_padding = egui::vec2(12.0, 6.0);
        style.spacing.interact_size.y = t.button_height;
        style.visuals.window_corner_radius = CornerRadius::same(t.radius);
        style.text_styles = [
            (
                egui::TextStyle::Heading,
                egui::FontId::new(t.heading_size, egui::FontFamily::Proportional),
            ),
            (
                egui::TextStyle::Body,
                egui::FontId::new(t.body_size, egui::FontFamily::Proportional),
            ),
            (
                egui::TextStyle::Button,
                egui::FontId::new(t.body_size, egui::FontFamily::Proportional),
            ),
            (
                egui::TextStyle::Small,
                egui::FontId::new((t.body_size - 2.0).max(9.0), egui::FontFamily::Proportional),
            ),
            (
                egui::TextStyle::Monospace,
                egui::FontId::new(t.body_size, egui::FontFamily::Monospace),
            ),
        ]
        .into_iter()
        .collect();
    });
}

/// Paints the page background. Liquid Glass gets a gradient plus soft blobs.
pub fn paint_backdrop(ui: &egui::Ui, t: &ThemeSpec) {
    let rect = ui.max_rect();
    let painter = ui.painter();
    match t.bg_alt {
        Some(bottom) => {
            let bands = 48;
            for index in 0..bands {
                let ratio = index as f32 / (bands - 1) as f32;
                let color = lerp_color(t.bg, bottom, ratio);
                let band = egui::Rect::from_min_max(
                    egui::pos2(
                        rect.left(),
                        rect.top() + rect.height() * index as f32 / bands as f32,
                    ),
                    egui::pos2(
                        rect.left() + rect.width(),
                        rect.top() + rect.height() * (index + 1) as f32 / bands as f32,
                    ),
                );
                painter.rect_filled(band, 0.0, color);
            }
            // Soft glass highlights.
            painter.circle_filled(
                egui::pos2(rect.left() + rect.width() * 0.18, rect.top() + rect.height() * 0.12),
                rect.width() * 0.28,
                Color32::from_rgba_unmultiplied(90, 160, 255, 26),
            );
            painter.circle_filled(
                egui::pos2(rect.right() - rect.width() * 0.12, rect.top() + rect.height() * 0.4),
                rect.width() * 0.24,
                Color32::from_rgba_unmultiplied(230, 120, 255, 22),
            );
            painter.circle_filled(
                egui::pos2(rect.left() + rect.width() * 0.4, rect.bottom()),
                rect.width() * 0.3,
                Color32::from_rgba_unmultiplied(80, 230, 210, 18),
            );
        }
        None => {
            painter.rect_filled(rect, 0.0, t.bg);
        }
    }
}

fn lerp_color(from: Color32, to: Color32, ratio: f32) -> Color32 {
    let mix = |a: u8, b: u8| (a as f32 + (b as f32 - a as f32) * ratio).round() as u8;
    Color32::from_rgba_unmultiplied(
        mix(from.r(), to.r()),
        mix(from.g(), to.g()),
        mix(from.b(), to.b()),
        mix(from.a(), to.a()),
    )
}
