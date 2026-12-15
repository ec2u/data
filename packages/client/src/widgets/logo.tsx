/*
 * Copyright © 2020-2026 EC2U Alliance
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { app } from "@grafctory/clay";
import { Link } from "@grafctory/clay-widgets/link";
import { createElement } from "preact";
import { ec2u } from "../index.core.js";
import "./logo.css";

const Flag = "M0.210002 17.71C0.210002 17.71 27.33 -13.25 113.69 7.39C164.85 19.62 213.19 24.5 253.09 0V133.99C253.09 133.99 196.78 168.37 101.61 140.96C27.88 119.73 -0.169998 152.93 -0.169998 152.93L0.210002 17.71Z";

const Letters = [
	"M20.54 109.91V45.7H55.86V53.91H31.03V73.38H53.11V81.49H31.03V101.7H55.86V109.91H20.54Z",
	"M69.61 60.83C72.52 55.85 76.48 51.96 81.48 49.16C86.48 46.36 91.95 44.96 97.9 44.96C104.71 44.96 110.76 46.64 116.06 49.99C121.36 53.34 125.21 58.09 127.6 64.24H115C113.34 61.04 111.04 58.63 108.1 57C105.16 55.37 101.75 54.56 97.89 54.56C93.66 54.56 89.89 55.51 86.58 57.42C83.27 59.33 80.68 62.03 78.81 65.54C76.94 69.04 76 73.1 76 77.72C76 82.34 76.93 86.41 78.81 89.94C80.68 93.48 83.27 96.2 86.58 98.1C89.89 100.01 93.66 100.96 97.89 100.96C101.75 100.96 105.15 100.15 108.1 98.52C111.04 96.89 113.34 94.48 115 91.28H127.6C125.21 97.43 121.36 102.17 116.06 105.49C110.76 108.81 104.7 110.47 97.9 110.47C91.89 110.47 86.4 109.07 81.44 106.27C76.47 103.47 72.53 99.58 69.62 94.6C66.71 89.62 65.25 83.99 65.25 77.72C65.25 71.45 66.7 65.81 69.61 60.83Z",
	"M155.15 69.18H168.02V77.62H136.51L151.9 58C154.14 55.11 155.74 52.75 156.7 50.9C157.65 49.06 158.13 47.33 158.13 45.72C158.13 43.97 157.56 42.53 156.42 41.39C155.27 40.26 153.84 39.69 152.12 39.69C150.14 39.69 148.7 40.41 147.81 41.84C146.91 43.27 146.37 45.51 146.18 48.56H136.17C136.14 43.08 137.75 38.83 140.98 35.83C144.21 32.83 148.21 31.32 152.97 31.32C157.4 31.32 161.02 32.61 163.83 35.2C166.64 37.79 168.04 41.11 168.04 45.15C168.04 49.19 166.4 53.48 163.12 58.28L160.43 62.22C159.37 63.81 158.02 65.61 156.4 67.65L155.15 69.18Z",
	"M188.68 45.79V86.47C188.68 91.33 189.95 94.99 192.5 97.45C195.04 99.91 198.58 101.14 203.12 101.14C207.66 101.14 211.29 99.91 213.83 97.45C216.37 94.99 217.65 91.33 217.65 86.47V45.79H228.14V86.47C228.14 91.7 227 96.13 224.74 99.76C222.47 103.39 219.44 106.1 215.63 107.88C211.83 109.67 207.63 110.56 203.03 110.56C198.43 110.56 194.24 109.67 190.47 107.88C186.7 106.1 183.71 103.39 181.5 99.76C179.29 96.13 178.19 91.7 178.19 86.47V45.79H188.68Z"
];


/**
 * Creates the site logo marking the side column of a page.
 *
 * Shows the EC2U Alliance logo, linked to the alliance website, beside the app name, linked to the home page, so a
 * reader can always reach both the alliance behind the hub and the home page of the hub itself. The logo takes a white
 * outline tracing the flag wherever a dark colour scheme is in force, whether pinned or taken from the platform.
 *
 * @returns The site logo
 */
export function Logo() {

	return createElement("ec2u-logo", {},

		<Link href={"https://ec2u.eu/"}>
			<svg role={"img"} aria-label={"EC2U Alliance"} viewBox={"0 0 254 158"}>
				<g>
					<path class={"outline"} d={Flag} fill={"none"} stroke={"white"} stroke-width={17.74} stroke-linejoin={"round"}/>
					<path d={Flag} fill={"#283169"}/>
					{Letters.map(letter => <path key={letter} d={letter} fill={"#F8D746"}/>)}
				</g>
			</svg>
		</Link>,
		<Link href={"/"}>{ec2u(app.name ?? "")}</Link>
	);

}
