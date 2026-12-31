# Lays out every base that stands on real terrain (terrain.py): where its airfields, town and wharves are, written into
# land/terrain.json for view/terrain.js. Airfields: near their real place (FIELDS, or the base's own position), turned and shifted to
# the flattest ground of their length; today's elevation data still shows most of the wartime strips, so they fall where they were.
# The heights under a field are smoothed in land/t_<area>_h.png. Town: flat ground by the shore, as big as the port's rating; wharves:
# straight out from the shore where the water opens. How many of the fields show follows the base's airfield rating in the game.
# usage: python3 -I tools/bake/bases.py [area ...] [--dry]     (after terrain.py; safe to run again)
import json, math, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'); land = f'{root}/land'; J = json.load(open(f'{land}/terrain.json')); BASES = json.load(open(f'{root}/1942.json'))['bases']
dry = '--dry' in sys.argv; only = [a for a in sys.argv[1:] if not a.startswith('-')]
# name, lat, lon, length m, how far it may move m, kind (F fighters, B bombers), soil (0 grey, 1 red, 2 coral, 3 paved), direction if known (degrees clockwise from north), airfield rating from which it shows (its place in the list)
FIELDS = {
 'rabaul': [('Lakunai', -4.2228, 152.1842, 1430, 0, 'F', 0, 119.8), ('Vunakanau', -4.3269, 152.1328, 1550, 0, 'B', 1, 130.1)],
 'guadalcanal': [('Henderson Field', -9.4281, 160.0547, 1500, 300, 'B', 0, None), ('Fighter One', -9.4370, 160.0680, 1100, 900, 'F', 0, None), ('Kukum', -9.4290, 160.0300, 1000, 900, 'F', 0, None)],
 'port_moresby': [('Seven Mile', -9.4434, 147.2200, 1500, 300, 'B', 1, None), ('Three Mile', -9.4800, 147.1950, 1200, 900, 'F', 1, None), ('Five Mile', -9.4270, 147.1800, 1400, 1200, 'B', 1, None)],
 'milne_bay': [('Gurney', -10.3115, 150.3339, 1500, 0, 'F', 1, 93), ('Turnbull', -10.3190, 150.3800, 1300, 900, 'B', 1, None)],
 'lae': [('Lae', -6.7331, 146.9958, 1000, 200, 'F', 0, None), ('Malahang', -6.7050, 147.0350, 1300, 900, 'B', 0, None)],
 'salamaua': [('Salamaua', -7.0700, 147.0300, 950, 1200, 'F', 0, None)],
 'gasmata': [('Gasmata', -6.2711, 150.3311, 1100, 900, 'F', 0, None)],
 'buna': [('Buna', -8.6650, 148.3900, 1100, 1500, 'F', 0, None)],
 'kavieng': [('Kavieng', -2.5794, 150.8079, 1300, 300, 'F', 0, None), ('Panapai', -2.5900, 150.8300, 1300, 1200, 'B', 0, None)],
 'manus': [('Lorengau', -2.0330, 147.2500, 1000, 1500, 'F', 0, None), ('Momote', -2.0619, 147.4242, 1500, 300, 'B', 0, None)],
 'buka': [('Buka', -5.4222, 154.6728, 1100, 300, 'F', 0, None), ('Bonis', -5.4500, 154.6900, 1300, 1500, 'B', 0, None)],
 'shortland': [('Kahili', -6.7880, 155.7780, 1400, 2500, 'B', 0, None), ('Ballale', -6.9906, 155.8872, 1400, 300, 'F', 0, None)],
 # from here on placed and turned by the wartime strips that still show in the satellite pictures (sat.py)
 'pearl': [('Ford Island', 21.36436, -157.96039, 1200, 0, 'F', 3, 48), ('Hickam', 21.325, -157.952, 1800, 250, 'B', 3, 53), ('Wheeler', 21.48242, -158.03671, 1300, 0, 'F', 0, 65), ('Kaneohe', 21.45026, -157.76761, 1700, 0, 'B', 3, 52), ('Ewa', 21.3233, -158.0483, 1000, 300, 'F', 3, None)],
 'nauru': [('Nauru', -.5475, 166.9192, 1500, 0, 'B', 2, 120)],                                                    # the strip of January 1943, under today's airport
 'midway': [('Eastern Island', 28.21122, -177.33299, 1600, 0, 'B', 2, 54), ('Eastern Island cross', 28.21094, -177.328, 950, 0, 'F', 2, 133)],
 'wake': [('Wake', 19.283, 166.635, 1520, 0, 'F', 2, 101)],
 'johnston': [('Johnston', 16.7286, -169.534, 1200, 0, 'F', 2, 67)],
 'palmyra': [('Cooper', 5.88845, -162.07895, 1450, 0, 'F', 2, 64.5)],
 'canton': [('Canton', -2.76851, -171.70599, 1900, 0, 'B', 2, 99)],
 'christmas_is': [('Casady', 1.98627, -157.34873, 2000, 0, 'B', 2, 90)],
 'funafuti': [('Fongafale', -8.52388, 179.19662, 1500, 0, 'B', 2, 44)],
 'truk': [('Eten', 7.3558, 151.8890, 1050, 0, 'F', 2, 32), ('Moen', 7.46211, 151.84331, 1200, 0, 'B', 0, 47), ('Param', 7.366, 151.79, 1100, 1000, 'F', 0, None)],
 'kwajalein': [('Roi', 9.39658, 167.47086, 1300, 0, 'F', 2, 51), ('Roi cross', 9.39735, 167.47115, 1000, 0, 'B', 2, 133), ('Kwajalein', 8.72037, 167.73151, 1500, 0, 'B', 2, 70)],
 'wotje': [('Wotje', 9.45878, 170.23819, 1500, 0, 'B', 2, 134), ('Wotje cross', 9.45544, 170.23689, 1000, 0, 'F', 2, 172)],
 'maloelap': [('Taroa', 8.70432, 171.23053, 1250, 0, 'B', 2, 50), ('Taroa cross', 8.70491, 171.22907, 1000, 0, 'F', 2, 125)],
 'mili': [('Mili', 6.08479, 171.73146, 1500, 0, 'F', 2, 59)],
 'eniwetok': [('Engebi', 11.66365, 162.23938, 1100, 250, 'F', 2, None)],
 'marcus': [('Marcus', 24.28942, 153.97974, 1250, 0, 'F', 2, 45)],
 'makin': [('Butaritari', 3.08635, 172.8127, 1400, 0, 'F', 2, 68, 2)],
 'tarawa': [('Betio', 1.35597, 172.92739, 1200, 0, 'F', 2, 100), ('Bonriki', 1.38168, 173.14767, 1800, 0, 'B', 2, 97)],
 'abemama': [('Abemama', 0.49075, 173.83123, 1650, 0, 'B', 2, 98)],
 'noumea': [('Tontouta', -22.0146, 166.2130, 1800, 300, 'B', 1, 115), ('Magenta', -22.2583, 166.4728, 1100, 300, 'F', 1, 170)],
 'suva': [('Nausori', -18.0433, 178.5592, 1500, 300, 'B', 0, 100)],
 'nandi': [('Nandi', -17.7554, 177.4434, 1800, 300, 'B', 1, 24), ('Nandi cross', -17.7490, 177.4600, 1300, 900, 'F', 0, None), ('Narewa', -17.7300, 177.4700, 1500, 1200, 'B', 0, None)],
 'samoa': [('Tafuna', -14.3310, -170.7105, 1500, 200, 'B', 1, 55)],
 'apia': [('Faleolo', -13.8300, -172.0083, 1500, 300, 'B', 1, 83)],
 'bora_bora': [('Motu Mute', -16.4444, -151.7513, 1500, 150, 'B', 2, 112)],
 'tongatapu': [("Fua'amotu", -21.2412, -175.1496, 1700, 300, 'B', 1, 110)],
 'wallis': [('Hihifo', -13.2383, -176.1992, 1500, 300, 'B', 1, 80)],
 'efate': [('Bauer Field', -17.6993, 168.3198, 1500, 300, 'F', 0, 110), ('Quoin Hill', -17.5400, 168.4400, 1200, 1500, 'F', 0, None)],
 'espiritu_santo': [('Pekoa', -15.5050, 167.2208, 1700, 300, 'B', 2, 120), ('Palikulo', -15.4900, 167.2450, 1500, 1200, 'B', 2, None), ('Turtle Bay', -15.3900, 167.1800, 1200, 1500, 'F', 2, None)],
 'saipan': [('Aslito', 15.1190, 145.7293, 1500, 300, 'B', 0, 73)],
 'tinian': [('Hagoi', 15.0730, 145.6380, 1450, 500, 'B', 0, 84), ('Gurguan', 15.0050, 145.6190, 1400, 700, 'F', 0, None)],
 'guam': [('Orote', 13.4372, 144.6400, 1350, 300, 'F', 1, 70), ('Agana', 13.4834, 144.7960, 1500, 300, 'B', 1, 66)],
 'palau': [('Peleliu', 6.9983, 134.2327, 1400, 200, 'B', 2, 42), ('Peleliu cross', 6.9975, 134.2300, 1000, 300, 'F', 2, 132), ('Airai', 7.3673, 134.5443, 1300, 300, 'F', 1, 90)],
 'ponape': [('Nanponmal', 6.9660, 158.1950, 1100, 1800, 'F', 1, None)],
 'chichi_jima': [('Susaki', 27.0800, 142.1850, 650, 2500, 'F', 0, None)],
 # Alaska and the Aleutians; the US coast; Australia and New Zealand; the Indies, the Philippines and Asia; Japan. Wartime fields by the positions of today's airports or old strips on the same ground
 'dutch_harbor': [('Dutch Harbor', 53.8995, -166.5440, 900, 250, 'F', 0, None)], 'umnak': [('Fort Glenn', 53.3795, -167.8897, 1500, 400, 'B', 0, None), ('Fort Glenn cross', 53.3880, -167.9000, 1200, 1500, 'F', 0, None)],
 'cold_bay': [('Fort Randall', 55.2061, -162.7254, 1600, 200, 'B', 0, 160), ('Fort Randall cross', 55.2150, -162.7100, 1200, 1200, 'F', 0, None)], 'kodiak': [('Kodiak', 57.7500, -152.4939, 1500, 350, 'B', 3, None), ('Fort Greely', 57.7600, -152.5150, 1100, 1500, 'F', 0, None)],
 'adak': [('Adak', 51.8780, -176.6460, 1500, 400, 'B', 0, None), ('Mitchell', 51.8900, -176.6550, 1200, 1500, 'F', 0, None)], 'sitka': [('Japonski', 57.0500, -135.3560, 700, 700, 'F', 0, None)], 'kiska': [('Kiska', 51.9740, 177.5480, 1000, 2500, 'F', 0, None)], 'attu': [('Alexai', 52.8230, 173.1700, 1100, 2500, 'F', 0, None)],
 'san_diego': [('North Island', 32.6992, -117.2110, 1700, 300, 'B', 3, None), ('Lindbergh', 32.7336, -117.1897, 1300, 200, 'F', 3, 105), ('Camp Kearny', 32.8680, -117.1430, 1600, 400, 'B', 3, None), ('Otay Mesa', 32.5722, -116.9800, 1300, 400, 'F', 3, None)],
 'san_pedro': [('Long Beach', 33.8177, -118.1516, 1500, 300, 'B', 3, None), ('Mines Field', 33.9425, -118.4050, 1500, 400, 'F', 3, 83)],
 'san_francisco': [('Alameda', 37.7870, -122.3190, 1300, 300, 'F', 3, None), ('Oakland', 37.7260, -122.2130, 1600, 400, 'B', 3, None), ('Hamilton', 38.0600, -122.5110, 1600, 300, 'B', 3, None), ('Mills Field', 37.6200, -122.3850, 1400, 500, 'F', 3, None)],
 'puget_sound': [('Boeing Field', 47.5300, -122.3020, 1700, 200, 'B', 3, 151), ('Sand Point', 47.6830, -122.2580, 1200, 300, 'F', 3, None), ('Bremerton', 47.4900, -122.7650, 1500, 300, 'F', 3, None)],
 'brisbane': [('Archerfield', -27.5703, 153.0080, 1300, 300, 'F', 0, None), ('Eagle Farm', -27.4280, 153.0850, 1500, 500, 'B', 3, None), ('Amberley', -27.6400, 152.7120, 1700, 300, 'B', 3, None)],
 'sydney': [('Mascot', -33.9400, 151.1720, 1300, 500, 'F', 3, None), ('Bankstown', -33.9244, 150.9880, 1300, 300, 'F', 3, None), ('Richmond', -33.6006, 150.7808, 1700, 300, 'B', 3, None)],
 'melbourne': [('Laverton', -37.8630, 144.7460, 1600, 400, 'B', 3, None), ('Essendon', -37.7280, 144.9020, 1400, 300, 'F', 3, None), ('Point Cook', -37.9322, 144.7533, 1200, 300, 'F', 0, None)],
 'townsville': [('Garbutt', -19.2525, 146.7650, 1700, 300, 'B', 3, None), ('Aitkenvale', -19.3000, 146.7600, 1300, 900, 'F', 0, None), ('Antil Plains', -19.4453, 146.8400, 1500, 1200, 'B', 0, None)],
 'darwin': [('RAAF Darwin', -12.4147, 130.8767, 1700, 300, 'B', 3, 110), ('Parap', -12.4306, 130.8436, 1000, 600, 'F', 1, None), ('Strauss', -12.6800, 131.0600, 1500, 1500, 'F', 1, None)],
 'fremantle': [('Pearce', -31.6678, 116.0150, 1700, 300, 'B', 3, None), ('Guildford', -31.9403, 115.9670, 1400, 400, 'F', 0, None)],
 'auckland': [('Whenuapai', -36.7878, 174.6300, 1600, 300, 'B', 3, None), ('Mangere', -36.9650, 174.7850, 1100, 900, 'F', 0, None)], 'wellington': [('Rongotai', -41.3240, 174.8060, 850, 300, 'F', 0, None)],
 'manila': [('Nichols', 14.5086, 121.0194, 1500, 300, 'B', 3, None), ('Nielson', 14.5560, 121.0260, 1300, 700, 'F', 0, None), ('Zablan', 14.6000, 121.0720, 1100, 900, 'F', 0, None)], 'corregidor': [('Kindley', 14.3940, 120.6070, 600, 400, 'F', 0, None)],
 'davao': [('Sasa', 7.1255, 125.6458, 1300, 300, 'B', 0, None), ('Matina', 7.0550, 125.5800, 1100, 1200, 'F', 0, None)], 'hong_kong': [('Kai Tak', 22.3280, 114.1980, 800, 700, 'F', 0, None)],
 'singapore': [('Tengah', 1.3872, 103.7086, 1500, 200, 'B', 0, 0), ('Seletar', 1.4169, 103.8678, 1300, 200, 'B', 0, 32), ('Sembawang', 1.4253, 103.8128, 1300, 200, 'F', 0, 50), ('Kallang', 1.3075, 103.8725, 1000, 300, 'F', 0, None)],
 'camranh': [('Cam Ranh', 11.9980, 109.2190, 1400, 400, 'B', 2, None), ('Nha Trang', 12.2275, 109.1920, 1200, 300, 'F', 2, None)], 'saigon': [('Tan Son Nhut', 10.8188, 106.6520, 1500, 300, 'B', 1, None), ('Bien Hoa', 10.9767, 106.8183, 1300, 300, 'B', 1, None), ('Thu Dau Mot', 10.9750, 106.6600, 1300, 1500, 'F', 1, None)],
 'takao': [('Okayama', 22.7828, 120.2630, 1500, 300, 'B', 0, None), ('Tainan', 22.9504, 120.2057, 1500, 300, 'F', 0, None), ('Heito', 22.6722, 120.4617, 1500, 400, 'B', 0, None), ('Takao', 22.7000, 120.2850, 1200, 1200, 'F', 0, None)], 'mako': [('Mako', 23.5687, 119.6280, 1200, 400, 'F', 1, None)],
 'tarakan': [('Juata', 3.3267, 117.5656, 1200, 300, 'F', 1, None)], 'manado': [('Mapanget', 1.5493, 124.9260, 1400, 300, 'F', 1, None)], 'balikpapan': [('Sepinggan', -1.2650, 116.8945, 1300, 300, 'F', 1, None), ('Manggar', -1.2130, 116.9750, 1500, 900, 'B', 1, None)],
 'kendari': [('Kendari II', -4.0816, 122.4182, 1700, 300, 'B', 1, None)], 'ambon': [('Laha', -3.7103, 128.0892, 1400, 300, 'B', 0, None), ('Liang', -3.5200, 128.3400, 1200, 2000, 'F', 0, None)], 'makassar': [('Mandai', -5.0617, 119.5540, 1500, 400, 'B', 0, None)],
 'bandjarmasin': [('Oelin', -3.4424, 114.7625, 1400, 400, 'B', 1, None)], 'palembang': [('Pladjoe P1', -2.8983, 104.6999, 1500, 400, 'B', 1, None)], 'bali': [('Den Pasar', -8.7482, 115.1700, 1200, 400, 'F', 2, None)], 'koepang': [('Penfoei', -10.1716, 123.6710, 1500, 300, 'B', 1, None)], 'dili': [('Dili', -8.5475, 125.5247, 900, 600, 'F', 0, None)],
 'batavia': [('Kemajoran', -6.1500, 106.8480, 1500, 500, 'B', 3, None), ('Tjililitan', -6.2664, 106.8910, 1500, 300, 'F', 0, None), ('Semplak', -6.5400, 106.7550, 1300, 700, 'F', 1, None)], 'surabaya': [('Perak', -7.2230, 112.7180, 1300, 700, 'F', 0, None)], 'tjilatjap': [('Tjilatjap', -7.6451, 109.0340, 1100, 300, 'F', 0, None)], 'kuching': [('Boekit Stabar', 1.4847, 110.3470, 1200, 500, 'F', 1, None)],
 'yokosuka': [('Oppama', 35.3180, 139.6400, 1300, 700, 'F', 3, None), ('Kisarazu', 35.3983, 139.9100, 1600, 300, 'B', 3, None), ('Atsugi', 35.4546, 139.4500, 1600, 300, 'F', 3, None), ('Haneda', 35.5500, 139.7600, 1000, 900, 'B', 3, None), ('Tateyama', 34.9870, 139.8290, 1100, 500, 'F', 3, None)],
 'kure': [('Iwakuni', 34.1439, 132.2330, 1500, 500, 'B', 3, None), ('Yoshijima', 34.3680, 132.4260, 900, 900, 'F', 0, None)], 'sasebo': [('Omura', 32.9280, 129.9350, 1500, 600, 'B', 3, None)], 'ominato': [('Ominato', 41.2328, 141.1328, 1200, 400, 'F', 0, None)], 'paramushiro': [('Kataoka', 50.7350, 156.1750, 1200, 3000, 'B', 0, None)] }
TOWN = {'dutch_harbor': (53.8800, -166.5400), 'umnak': (53.3850, -167.8800), 'cold_bay': (55.2020, -162.7080), 'kodiak': (57.7900, -152.4050), 'adak': (51.8620, -176.6350), 'sitka': (57.0530, -135.3340), 'kiska': (51.9780, 177.5450), 'attu': (52.9350, 173.2350),
 'san_diego': (32.7130, -117.1600), 'san_pedro': (33.7400, -118.2850), 'san_francisco': (37.7920, -122.3980), 'puget_sound': (47.5650, -122.6330), 'brisbane': (-27.4600, 153.0450), 'sydney': (-33.8640, 151.2080), 'melbourne': (-37.8350, 144.9400), 'townsville': (-19.2570, 146.8180), 'darwin': (-12.4620, 130.8420), 'fremantle': (-32.0530, 115.7500), 'auckland': (-36.8450, 174.7680), 'wellington': (-41.2830, 174.7770),
 'manila': (14.5900, 120.9750), 'corregidor': (14.3870, 120.5800), 'davao': (7.0650, 125.6100), 'hong_kong': (22.2980, 114.1720), 'singapore': (1.2720, 103.8420), 'camranh': (11.9000, 109.1500), 'saigon': (10.7720, 106.7030), 'takao': (22.6180, 120.2800), 'mako': (23.5640, 119.5650), 'tarakan': (3.2950, 117.6300), 'manado': (1.4930, 124.8390), 'balikpapan': (-1.2700, 116.8100), 'kendari': (-3.9720, 122.5900), 'ambon': (-3.6950, 128.1830),
 'makassar': (-5.1330, 119.4080), 'bandjarmasin': (-3.3250, 114.5900), 'palembang': (-2.9900, 104.7600), 'bali': (-8.7380, 115.2120), 'koepang': (-10.1620, 123.5800), 'dili': (-8.5550, 125.5780), 'batavia': (-6.1080, 106.8820), 'surabaya': (-7.2050, 112.7350), 'tjilatjap': (-7.7350, 109.0150), 'kuching': (1.5590, 110.3450), 'yokosuka': (35.2850, 139.6650), 'kure': (34.2380, 132.5600), 'sasebo': (33.1650, 129.7200), 'ominato': (41.2480, 141.1500), 'paramushiro': (50.6750, 156.1250), 'noumea': (-22.2700, 166.4400), 'suva': (-18.1400, 178.4240), 'nandi': (-17.7780, 177.3950), 'samoa': (-14.2800, -170.6900), 'apia': (-13.8330, -171.7650), 'bora_bora': (-16.5070, -151.7500), 'tongatapu': (-21.1380, -175.2000), 'wallis': (-13.2820, -176.1750), 'efate': (-17.7400, 168.3140),
 'espiritu_santo': (-15.5150, 167.1770), 'saipan': (15.2050, 145.7200), 'tinian': (14.9680, 145.6250), 'guam': (13.4750, 144.7500), 'palau': (7.3420, 134.4790), 'ponape': (6.9650, 158.2080), 'chichi_jima': (27.0950, 142.1920),
 'rabaul': (-4.2035, 152.1838), 'lae': (-6.7300, 147.0010), 'salamaua': (-7.0300, 147.0480), 'port_moresby': (-9.4750, 147.1530), 'tulagi': (-9.1040, 160.1490), 'kavieng': (-2.5730, 150.7990), 'manus': (-2.0230, 147.2700), 'milne_bay': (-10.3120, 150.3560),
 'finschhafen': (-6.6000, 147.8550), 'shortland': (-7.0680, 155.8850), 'buka': (-5.4230, 154.6700), 'guadalcanal': (-9.4240, 160.0350),
 'pearl': (21.3480, -157.9560), 'truk': (7.3690, 151.8800), 'midway': (28.2120, -177.3750), 'wake': (19.2990, 166.6330), 'palmyra': (5.8870, -162.0930), 'christmas_is': (1.9840, -157.4740), 'canton': (-2.8050, -171.7160), 'funafuti': (-8.5230, 179.1960), 'kwajalein': (8.7290, 167.7370),
 'wotje': (9.4530, 170.2350), 'maloelap': (8.7040, 171.2230), 'jaluit': (5.9240, 169.6430), 'mili': (6.0880, 171.7300), 'eniwetok': (11.3450, 162.3260), 'makin': (3.0760, 172.7900), 'tarawa': (1.3570, 172.9330), 'abemama': (.3960, 173.9100), 'johnston': (16.7310, -169.5310)}   # where the base's own position is only near it
MORE = {'pearl': [('Honolulu', 21.3080, -157.8600, 1300, 3)]}                                    # towns that are not the base itself: name, lat, lon, radius, piers
VEG = {'midway': 'scrub', 'wake': 'scrub', 'johnston': 'scrub', 'canton': 'scrub', 'marcus': 'scrub'}      # coral islands that never had coconut plantations to speak of
GRASS = {'noumea': .7, 'nandi': .7, 'pearl': .55, 'nauru': .5, 'ocean_island': .5, 'port_moresby': .9, 'guadalcanal': .15, 'lae': .1, 'buna': .25}                                                           # drier ground: more open grass
VENT = {'rabaul': [-4.2389, 152.2098]}
RAD = [230, 380, 600, 800, 1050, 1200]; PIERS = [0, 1, 2, 3, 3, 3]
merc = lambda la: np.degrees(np.log(np.tan(np.pi / 4 + np.radians(la) / 2))); inv = lambda y: np.degrees(2 * np.arctan(np.exp(np.radians(y))) - np.pi / 2)
for name, A in J.items():
    if only and name not in only: continue
    lo0, la0, lo1, la1 = A['box']; N = A['n']; img = np.array(Image.open(f'{land}/t_{name}_h.png')); h = (img[..., 0].astype('f4') * 256 + img[..., 1]) / 2; sd = (img[..., 2].astype('f4') - 128) * 10; H0 = h.copy()
    side = (lo1 - lo0) * 111320 * math.cos(math.radians((la0 + la1) / 2)); M = side / N; y1 = merc(la1); y0 = merc(la0)
    m = lambda la, lo: ((lo - lo0) / (lo1 - lo0) * side, (y1 - merc(la)) / (y1 - y0) * side); ll = lambda x, z: [round(float(inv(y1 - z / side * (y1 - y0))), 5), round(float(lo0 + x / side * (lo1 - lo0)), 5)]
    at = lambda a, x, z: nd.map_coordinates(a, [np.atleast_1d(z) / M - .5, np.atleast_1d(x) / M - .5], order=1, mode='nearest').squeeze()[()]
    sites = []; taken = []
    ISLE = A.get('coral'); mine = [b for b in BASES if lo0 < b['lon'] < lo1 and la0 < b['lat'] < la1]
    for b in mine + [{'id': '', 'lat': q[1], 'lon': q[2], 'R': q[3], 'P': q[4]} for q in MORE.get(name, [])]:
        id = b['id']; S = {'base': id, 'fields': []}; port = b.get('port', 0)
        for n, la, lo, L, free, kind, red, brg, *least in FIELDS.get(id, []):
            W = 90 if kind == 'F' else 110; cx, cz = m(la, lo); best = None; q = np.linspace(-L / 2 - 40, L / 2 + 40, 40); r = np.linspace(-W / 2 - 40, W / 2 + 40, 6); Q, Rr = np.meshgrid(q, r)
            step = max(45, free / 9); off = [0.] if not free else np.arange(-free, free + 1, step); angs = [math.radians(brg - 90)] if brg is not None else np.arange(0, math.pi, math.pi / 24)
            for stage in range(2):                                                                                # coarse, then fine round the best
                if stage:
                    if brg is not None or best is None: break
                    _, bx, bz, ba, *_ = best; cand = [(bx + i * step / 3, bz + j * step / 3, ba + k * math.pi / 96) for i in (-1, 0, 1) for j in (-1, 0, 1) for k in (-2, -1, 0, 1, 2)]
                else: cand = [(cx + i, cz + j, a) for i in off for j in off if i * i + j * j <= free * free + 1 for a in angs]
                for x, z, a in cand:
                    X = x + Q * math.cos(a) - Rr * math.sin(a); Z = z + Q * math.sin(a) + Rr * math.cos(a); s = at(sd, X, Z); wet = float(np.clip(70 - s, 0, 400).mean())
                    if free and (s.min() < -20 or any(math.hypot(x - u, z - v) < 900 for u, v in taken)): continue
                    e = at(h, X, Z); c = np.linalg.lstsq(np.stack([Q.ravel(), Rr.ravel(), np.ones(Q.size)], 1), e.ravel(), rcond=None)[0]; dev = float(np.std(e.ravel() - (c[0] * Q + c[1] * Rr + c[2]).ravel()))
                    k = dev + abs(c[0]) * 220 + abs(c[1]) * 90 + wet * .08 + math.hypot(x - cx, z - cz) / 700
                    if best is None or k < best[0]: best = (k, x, z, a, c, dev)
            if best is None: print('  no room for', n); continue
            k, x, z, a, c, dev = best; taken.append((x, z)); jj, ii = np.mgrid[0:N, 0:N]; dx = (ii + .5) * M - x; dz = (jj + .5) * M - z; qq = dx * math.cos(a) + dz * math.sin(a); rr = -dx * math.sin(a) + dz * math.cos(a)
            g = np.clip(1 - np.maximum(np.abs(qq) - L / 2 - 30, np.abs(rr) - W / 2 - 90) / 130, 0, 1); g = g * g * (3 - 2 * g) * np.clip((sd - 10) / 50, 0, 1); h = h * (1 - g) + np.maximum(c[0] * qq + c[1] * rr * .3 + c[2], 1.5) * g
            S['fields'].append({'n': n, 'at': ll(x, z), 'len': L, 'wide': W, 'a': round(float(a), 3), 'red': red, 'kind': kind, **({'min': least[0]} if least else {})}); print(f'  {id}: {n} {ll(x, z)} heading {(math.degrees(a) + 90) % 180:.0f}, moved {math.hypot(x - cx, z - cz):.0f} m, roughness {dev:.1f} m, height {c[2]:.0f} m')
        # the town: most flat dry ground within its radius, near where the base is, a short walk from the water
        R = b.get('R') or min(RAD[port], 420 if ISLE else 9999); port = b.get('P', port); cx, cz = m(*TOWN.get(id, (b['lat'], b['lon']))); fixed = id == 'rabaul'; TOWN.setdefault('', (b['lat'], b['lon'])) if not id else None; best = None; sm = nd.gaussian_filter(h, 1.5); gz, gx = np.gradient(sm, M); flat = np.hypot(gx, gz) < .12; far = 1500 if id in TOWN else 6000
        rr = np.sqrt(np.random.default_rng(1).random(120)) * R; ph = np.random.default_rng(2).random(120) * 6.283; clear = lambda x, z: all(math.hypot(x - u, z - v) > R + 250 for u, v in taken)
        for deep in (120, 50, 25):                                                                               # a small island has no ground far from the water
          if best: break
          for i, j in [(0, 0)] if fixed else [(i, j) for i in np.arange(-far, far + 1, 150) for j in np.arange(-far, far + 1, 150)]:
                x, z = cx + i, cz + j; s0 = float(at(sd, x, z))
                if not fixed and not (min(deep, R * .4) < s0 < R * .75 + 60): continue
                X, Z = x + rr * np.cos(ph), z + rr * np.sin(ph); ok = (at(sd, X, Z) > 55) & (at(flat.astype('f4'), X, Z) > .5); k = ok.mean() - math.hypot(i, j) / (4000 if id in TOWN else 9000) - (0 if clear(x, z) else .25)
                if best is None or k > best[0]: best = (k, x, z)
        if best is None: print('  no town at', id); sites.append(S); continue
        _, x, z = best; e = 260; gx_, gz_ = float(at(sd, x + e, z) - at(sd, x - e, z)), float(at(sd, x, z + e) - at(sd, x, z - e)); shore = math.atan2(-gz_, -gx_)      # toward the water
        a = .12 if fixed else -(shore + math.pi / 2); a = (a + math.pi / 4) % (math.pi / 2) - math.pi / 4; S['town'] = ll(x, z) + [R, round(float(a), 3)]
        piers = []; dirs = [math.pi] if fixed else [shore + k * .35 for k in (0, 1, -1, 2, -2)]
        for d in dirs:
            for t in ([m(-4.2068, 152.18)[1] - z, m(-4.21, 152.18)[1] - z, m(-4.2142, 152.18)[1] - z] if fixed else [0, .28 * R, -.28 * R, .55 * R, -.55 * R, .8 * R, -.8 * R]):
                if len(piers) >= PIERS[port]: break
                px, pz = (x, z + t) if fixed else (x - math.sin(d) * t, z + math.cos(d) * t); k = 0
                while k < 500 and at(sd, px, pz) > 4: px += 5 * math.cos(d); pz += 5 * math.sin(d); k += 1
                L = [26, 20, 15][len(piers)] * (1 if port > 2 else .7); out = at(sd, px + np.array([.5, 1, 1.6]) * L * 10 * math.cos(d), pz + np.array([.5, 1, 1.6]) * L * 10 * math.sin(d))
                if k >= 500 or out.max() > -15 or any(math.hypot(px - u, pz - v) < 170 for u, v, *_ in piers): continue
                piers.append((px, pz, d, round(L)))
        S['size'] = [b.get('port') or 0, b.get('airfield') or 0, b.get('garrison') or 0]                # how big a place it was in January 1942 (view/town.js); Eniwetok keeps only its first pier: an anchorage, not a port
        if id == 'eniwetok': piers = piers[:1]
        S['piers'] = [ll(u, v) + [round(float(d), 3), L] for u, v, d, L in piers]
        if port >= 1:                                                                                          # fuel tanks at the edge of the town, back from the water
            c = [(x + math.cos(t) * R * .92, z + math.sin(t) * R * .92) for t in np.arange(0, 6.28, .2)]; c = [(u, v) for u, v in c if at(sd, u, v) > 90 and at(np.hypot(gx, gz), u, v) < .12] or [(x, z)]; u, v = min(c, key=lambda q: at(sd, *q)); S['tanks'] = ll(u, v)
        if id in VENT: S['vent'] = VENT[id]
        print(f"  {id}: town {S['town']}, {len(piers)} piers, {b.get('airfield')} airfield rating"); sites.append(S)
    J[name]['sites'] = sites; J[name]['grass'] = GRASS.get(name, 0); J[name].update({'veg': VEG.get(name, 'palm')} if ISLE else {}); print(name, 'flattened', int((np.abs(h - H0) > .5).sum()), 'cells')
    if os.environ.get('LOOK'):
        from PIL import ImageDraw; im = Image.fromarray((np.clip(np.stack([np.where(sd > 0, 60 + h * .4 + 40 * flat, 40), np.where(sd > 0, 110 + h * .3, 80), np.where(sd > 0, 50 + h * .3, 130)], -1), 0, 255)).astype('u1')); d = ImageDraw.Draw(im); P = []
        for S in sites:
            for f in S['fields']: x, z = m(*f['at']); c, s = math.cos(f['a']) * f['len'] / 2, math.sin(f['a']) * f['len'] / 2; d.line([(x - c) / M, (z - s) / M, (x + c) / M, (z + s) / M], fill=(255, 230, 150), width=3); P.append((x / M, z / M))
            if 'town' in S: x, z = m(*S['town'][:2]); r = S['town'][2]; d.ellipse([(x - r) / M, (z - r) / M, (x + r) / M, (z + r) / M], outline=(255, 90, 60)); P.append((x / M, z / M))
            for q in S.get('piers', []): x, z = m(*q[:2]); d.line([x / M, z / M, (x + math.cos(q[2]) * q[3] * 10) / M, (z + math.sin(q[2]) * q[3] * 10) / M], fill=(255, 255, 255), width=2)
        x0, x1 = max(0, min(p[0] for p in P) - 70), min(N, max(p[0] for p in P) + 70); z0, z1 = max(0, min(p[1] for p in P) - 70), min(N, max(p[1] for p in P) + 70); im = im.crop((int(x0), int(z0), int(x1), int(z1))); k = 640 / max(im.size); im.resize((int(im.size[0] * k), int(im.size[1] * k))).save(f"{os.environ['LOOK']}/b_{name}.png")
    if not dry: H = np.round(np.clip(h, 0, 32767) * 2).astype('u4'); Image.fromarray(np.stack([H >> 8, H & 255, img[..., 2]], -1).astype('u1')).save(f'{land}/t_{name}_h.png', optimize=True)
if not dry:
    import fcntl
    with open(f'{land}/terrain.json', 'r+') as q: fcntl.flock(q, fcntl.LOCK_EX); K = json.load(q); K.update({n: J[n] for n in J if not only or n in only}); q.seek(0); q.truncate(); json.dump(K, q)   # several may run at once
