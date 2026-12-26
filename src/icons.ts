// The icons that a control can have. Each file adds one icon to M3E.
const files = import.meta.glob([
  './{directions_car,local_shipping,agriculture,front_loader,forklift,train,tram,two_wheeler,directions_boat,sailing,flight,helicopter}.js',
  './{rocket_launch,toys,smart_toy,speed,swap_vert,swap_horiz,open_with,height,unfold_more,unfold_less,rotate_left,rotate_right}.js',
  './{turn_left,turn_right,arrow_upward,arrow_downward,arrow_back,arrow_forward,keyboard_double_arrow_up,keyboard_double_arrow_down}.js',
  './{lightbulb,flashlight_on,highlight,wb_twilight,flare,light_mode,emergency,siren,bolt,campaign,volume_up,music_note}.js',
  './{precision_manufacturing,construction,build,anchor,link,lock,lock_open,door_open,garage,mode_fan,cyclone,air,water_drop}.js',
  './{local_fire_department,power_settings_new,play_arrow,star,flag}.js',
], { base: '/node_modules/@m3e/icons/dist/outlined/', eager: true });

export const ICONS = Object.keys(files).map(path => path.replace(/^.*\/|\.js$/g, ''));
