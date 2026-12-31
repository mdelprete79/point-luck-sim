#!/bin/sh
# bake every area of real terrain: name lat lon half-width (degrees) size kind. usage: areas.sh <dem_dir> <sat_dir> [names...]   (three at a
# time, about a minute each). An area with a kind has its reefs from a satellite picture: sat.py <sat_dir> name lat lon half size first
D=$1; T=$2; shift 2; H=$(dirname "$0"); W=" $* "
while read n la lo h s k; do case "$W" in "  "|*" $n "*) echo "$n $la $lo $h $s ${k:-high} $([ -n "$k" ] && echo "$T")";; esac; done <<X | xargs -P 3 -L 1 sh -c 'python3 -I "$0/terrain.py" "$1" "$0/../../land" "$2" "$3" "$4" "$5" "$6" $7 $8 | tail -1 | cut -c1-20' "$H" "$D"
rabaul -4.235 152.18 0.4 2048
guadalcanal -9.3 160.1 0.4 2048
lae -6.8 147.4 0.5 2048
port_moresby -9.42 147.2 0.3 1536
milne_bay -10.35 150.45 0.35 1792
buna -8.7 148.4 0.3 1536
gasmata -6.25 150.3 0.3 1536
kavieng -2.65 150.85 0.3 1536
manus -2.05 147.2 0.4 2048
buka -5.4 154.7 0.3 1536
shortland -6.95 155.8 0.4 2048
rekata_bay -7.8 158.95 0.45 2048
pearl 21.45 -157.97 0.4 2048 high
truk 7.40 151.75 0.42 2048 high
midway 28.23 -177.36 0.12 1536 atoll
wake 19.29 166.63 0.06 1024 atoll
johnston 16.74 -169.52 0.1 1536 atoll
palmyra 5.88 -162.08 0.12 1536 atoll
christmas_is 1.86 -157.38 0.25 2048 atoll
canton -2.81 -171.68 0.1 1536 atoll
funafuti -8.52 179.12 0.16 1536 atoll
kwajalein 9.05 167.35 0.5 2560 atoll
wotje 9.45 170.05 0.25 2048 atoll
maloelap 8.75 171.05 0.3 2048 atoll
jaluit 6.03 169.57 0.3 2048 atoll
mili 6.1 171.9 0.25 2048 atoll
eniwetok 11.5 162.2 0.27 2048 atoll
marcus 24.29 153.98 0.05 1024 atoll
makin 3.17 172.87 0.25 2048 atoll
tarawa 1.45 173.02 0.2 2048 atoll
abemama 0.4 173.87 0.15 1536 atoll
nauru -0.53 166.93 0.06 1024 raised
ocean_island -0.86 169.54 0.05 1024 raised
noumea -22.15 166.35 0.3 2048 high
suva -18.1 178.45 0.25 1792 high
nandi -17.75 177.45 0.3 2048 high
samoa -14.3 -170.7 0.18 1536 high
apia -13.88 -171.8 0.35 2048 high
espiritu_santo -15.45 167.15 0.35 2048 high
efate -17.66 168.4 0.3 2048 high
tongatapu -21.17 -175.18 0.25 1792 high
wallis -13.29 -176.19 0.14 1536 high
bora_bora -16.5 -151.74 0.12 1536 high
saipan 15.1 145.7 0.25 1792 high
guam 13.43 144.8 0.3 2048 high
palau 7.25 134.45 0.4 2048 high
ponape 6.9 158.22 0.22 1536 high
chichi_jima 27.08 142.2 0.12 1024 high
dutch_harbor 53.88 -166.55 0.3 1536
umnak 53.40 -167.95 0.4 1792
cold_bay 55.20 -162.70 0.45 1792
kodiak 57.75 -152.42 0.45 1792
adak 51.88 -176.63 0.35 1792
sitka 57.07 -135.38 0.4 1792
kiska 51.99 177.53 0.3 1536
attu 52.90 173.05 0.4 1792
brisbane -27.45 153.06 0.42 2048
sydney -33.86 151.10 0.45 2048
melbourne -37.88 144.92 0.42 2048
townsville -19.26 146.85 0.32 1792
darwin -12.52 130.92 0.4 2048
fremantle -31.92 115.82 0.4 2048
auckland -36.85 174.76 0.38 2048
wellington -41.29 174.80 0.32 1792
san_francisco 37.80 -122.38 0.42 2048
san_diego 32.72 -117.15 0.32 1792
san_pedro 33.80 -118.26 0.35 1792
puget_sound 47.58 -122.52 0.5 2048
manila 14.48 120.80 0.42 2048
davao 7.05 125.62 0.3 1536 high
hong_kong 22.32 114.12 0.35 2048
singapore 1.33 103.83 0.32 2048
camranh 12.0 109.18 0.38 2048
saigon 10.75 106.75 0.36 1792
takao 22.72 120.32 0.4 2048
mako 23.56 119.58 0.2 1536 high
tarakan 3.33 117.62 0.25 1536
manado 1.50 124.88 0.3 1536 high
balikpapan -1.23 116.86 0.28 1536
kendari -4.0 122.52 0.32 1792 high
ambon -3.65 128.17 0.3 1792 high
makassar -5.12 119.46 0.28 1536 high
bandjarmasin -3.38 114.66 0.3 1536
palembang -2.96 104.76 0.3 1536
bali -8.68 115.20 0.28 1536 high
koepang -10.18 123.60 0.28 1536 high
dili -8.55 125.57 0.25 1536 high
batavia -6.25 106.88 0.42 2048
surabaya -7.25 112.76 0.35 1792
tjilatjap -7.72 109.0 0.3 1536
kuching 1.58 110.36 0.3 1536
yokosuka 35.30 139.70 0.45 2048
kure 34.24 132.45 0.42 2048
sasebo 33.08 129.80 0.38 2048
ominato 41.25 141.10 0.35 1792
paramushiro 50.60 156.15 0.5 1792
X
# pictures of July to September only (sat.py ... snow): dutch_harbor umnak cold_bay adak kiska attu kodiak sitka paramushiro. After sat.py and terrain.py: color.py, bases.py, roads.py, beach.mjs
