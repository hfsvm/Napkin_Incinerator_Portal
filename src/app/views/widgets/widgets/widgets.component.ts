import {
  Component,
  AfterContentInit,
  OnDestroy,
  ViewEncapsulation,
  ElementRef,
  ViewChild,
} from '@angular/core';
import { Subscription } from 'rxjs';
import * as d3 from 'd3';
import { DataService } from '../../../service/data.service';
import { CommonDataService } from '../../../Common/common-data.service';
import { DashboardRefreshService } from '../../../service/dashboard-refresh.service';

@Component({
  selector: 'app-widgets',
  templateUrl: './widgets.component.html',
  styleUrls: ['./widgets.component.scss'],
  encapsulation: ViewEncapsulation.None,
})
export class WidgetsComponent implements AfterContentInit, OnDestroy {
  @ViewChild('machineChart') machineChartRef!: ElementRef;
  @ViewChild('stockChart') stockChartRef!: ElementRef;
  @ViewChild('burningChart') burningChartRef!: ElementRef;

  totalMachines = 0;
  activeMachines = 0;
  inactiveMachines = 0;
  napkinsDispensed: number | string = 0;
  okStock = 0;
  lowStock = 0;
  emptyStock = 0;
  totalburningcycles = 0;
  totalCollection = 0;

  // Burning stats (only for SSA)
  burningEnabled = 0;
  burningDisabled = 0;

  merchantId: string | null = null;
  refreshCountdown = 0;
  private refreshInterval = 120;
  private countdownInterval!: any;
  private refreshSubscription!: Subscription;

  constructor(
    private dataService: DataService,
    private commonDataService: CommonDataService,
    private dashboardRefreshService: DashboardRefreshService
  ) {}

  ngAfterContentInit(): void {
    document.body.style.overflow = 'hidden';
    this.merchantId = this.commonDataService.merchantId;
    if (this.merchantId) {
      this.fetchDashboardData();
      this.startRefreshCountdown();
      this.refreshSubscription =
        this.dashboardRefreshService.refresh$.subscribe(() => {
          this.fetchDashboardData();
          this.resetRefreshCountdown();
        });
    }
  }

  ngOnDestroy(): void {
    document.body.style.overflow = '';
    if (this.refreshSubscription) this.refreshSubscription.unsubscribe();
    if (this.countdownInterval) clearInterval(this.countdownInterval);
  }

  startRefreshCountdown(): void {
    this.refreshCountdown = this.refreshInterval;
    this.countdownInterval = setInterval(() => {
      this.refreshCountdown--;
      if (this.refreshCountdown <= 0)
        this.refreshCountdown = this.refreshInterval;
    }, 1000);
  }

  resetRefreshCountdown(): void {
    this.refreshCountdown = this.refreshInterval;
  }

  isSSALogin(): boolean {
    if (this.commonDataService.userDetails?.projectId === 8) {
      return true;
    }
    const projectId = localStorage.getItem('projectId');
    return projectId === '8';
  }

 getNapkinsLabel(): string {
  // For SSA users, show "Napkins Dispensed" as title, but value will be N/A
  return 'Napkins Dispensed';
}

  fetchDashboardData(): void {
    if (!this.merchantId) return;

    const userDetails = this.commonDataService.userDetails;
    if (!userDetails || !Array.isArray(userDetails.clients)) return;
    
    const isSSA = this.isSSALogin();
    
    const states: string[] = [];
    const districts: string[] = [];
    const zones: string[] = [];
    const wards: string[] = [];
    const beats: string[] = [];
    const machines: string[] = [];
    const clientIds: string[] = [];
    const projectIds: string[] = [];

    userDetails.clients?.forEach((client: any) => {
      if (client.clientId) {
        clientIds.push(client.clientId.toString());
      }

      client.projects?.forEach((project: any) => {
        if (project.projectId) {
          projectIds.push(project.projectId.toString());
        }

        project.states?.forEach((state: any) => {
          if (state.state) {
            states.push(state.state);
          }

          state.districts?.forEach((district: any) => {
            if (district.district) {
              districts.push(district.district);
            }

            district.zones?.forEach((zone: any) => {
              // Only the SSA project (projectId 8) has a real zone/ward level;
              // other projects nest a placeholder node named after the project
              // here just to keep beats reachable, so skip recording it as a zone.
              if (zone.zone && project.projectId === 8) {
                zones.push(zone.zone);
              }

              zone.wards?.forEach((ward: any) => {
                if (ward.ward && project.projectId === 8) {
                  wards.push(ward.ward);
                }

                ward.beats?.forEach((beat: any) => {
                  if (beat.beat) {
                    beats.push(beat.beat);
                  }

                  if (Array.isArray(beat.machines)) {
                    machines.push(...beat.machines);
                  }
                });
              });
            });
          });
        });
      });
    });

    const queryParams: any = {
      merchantId: this.merchantId,
      machineStatus: ['1', '2'],
      stockStatus: ['0', '1', '2'],
      burnStatus: ['1', '2'],
      state: states.join(','),
      district: districts.join(','),
      client: clientIds.join(','),
      project: projectIds.join(','),
      zone: zones.join(','),
      ward: wards.join(','),
      beat: beats.join(','),
    };

    this.dataService.getMachineDashboardSummary(queryParams).subscribe({
      next: (response) => {
        if (response.code === 200 && response.data) {
          const {
            machinesInstalled = 0,
            machinesRunning = 0,
            totalBurningCycles = 0,
            totalCollection = 0,
            itemsDispensed = 0,
            stockEmpty = 0,
            stockLow = 0,
            burningEnabled = 0,
          } = response.data;

          this.totalMachines = machinesInstalled;
          this.activeMachines = machinesRunning;
          this.inactiveMachines = machinesInstalled - machinesRunning;
          this.totalburningcycles = totalBurningCycles;
          this.totalCollection = totalCollection;
          
          // For SSA users, show N/A for napkins
          this.napkinsDispensed = isSSA ? 'N/A' : itemsDispensed;
          
          this.emptyStock = stockEmpty;
          this.lowStock = stockLow;
          this.okStock = machinesInstalled - (stockEmpty + stockLow);

          // Calculate burning stats for SSA users
          this.burningEnabled = burningEnabled;
          this.burningDisabled = machinesInstalled - burningEnabled;

          // Update machine chart (always show)
          this.updateMachineChart();
          
          // Show different chart based on login type
          if (isSSA) {
            this.updateBurningChart();  // Show Burning Status for SSA
          } else {
            this.updateStockChart();     // Show Stock Status for normal users
          }
        }
      },
      error: (error) => {
        console.error('Error fetching dashboard data:', error);
      },
    });
  }

  updateMachineChart(): void {
    const data = [
      { label: 'Online', value: this.activeMachines, color: '#4CAF50' },
      { label: 'Offline', value: this.inactiveMachines, color: '#D32F2F' },
    ];
    this.drawD3PieChart(this.machineChartRef.nativeElement, data, 0);
  }

  updateStockChart(): void {
    const data = [
      { label: 'Full Stock', value: this.okStock, color: '#4CAF50' },
      { label: 'Low Stock', value: this.lowStock, color: '#FFC107' },
      { label: 'Empty Stock', value: this.emptyStock, color: '#D32F2F' },
    ];
    this.drawD3PieChart(this.stockChartRef.nativeElement, data, 50);
  }

  // Burning Status Pie Chart - Only for SSA users
  updateBurningChart(): void {
    const data = [
      {
        label: 'Burning Enabled',
        value: this.burningEnabled,
        color: '#D32F2F', // 🔴 Red
      },
      {
        label: 'Burning Disabled',
        value: this.burningDisabled,
        color: '#4CAF50', // 🟢 Green
      },
    ];
    this.drawD3PieChart(this.burningChartRef.nativeElement, data, 50);
  }

  drawD3PieChart(
    container: HTMLElement,
    data: { label: string; value: number; color: string }[],
    marginOffset: number
  ): void {
    // Clear previous chart
    d3.select(container).selectAll('*').remove();

    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const containerWidth = container.parentElement?.clientWidth || viewportWidth;
    const isMobile = viewportWidth <= 768;
    const chartSize = isMobile
      ? Math.min(containerWidth - 20, Math.floor(viewportHeight * 0.35))
      : Math.floor(viewportHeight * 0.58);
    const width = chartSize;
    const height = chartSize;
    const radius = Math.min(width, height) / 2.5;

    const svg = d3
      .select(container)
      .append('svg')
      .attr('width', width)
      .attr('height', height)
      .append('g')
      .attr('transform', `translate(${width / 2}, ${height / 2})`);

    const pie = d3.pie<any>().value((d: any) => d.value);

    const arc = d3
      .arc<any>()
      .innerRadius(marginOffset)
      .outerRadius(radius - 15);

    const outerArc = d3
      .arc<any>()
      .innerRadius(radius * 1.1)
      .outerRadius(radius * 1.1);

    const labelLineStartArc = d3
      .arc<any>()
      .innerRadius((radius + marginOffset) / 2)
      .outerRadius((radius + marginOffset) / 2);

    const total = data.reduce((sum, d) => sum + d.value, 0);
    const pieData = pie(data);

    const arcs = svg.selectAll('arc').data(pieData).enter().append('g');

    // Draw pie slices
    arcs
      .append('path')
      .attr('d', arc)
      .attr('fill', (d: any) => d.data.color);

    // Labels and connecting lines
    let smallLabelCount = 0;
    const spacing = 20;

    arcs.each(function (d: any) {
      const group = d3.select(this);
      const percent = total === 0 ? 0 : (d.data.value / total) * 100;

      if (percent <= 0) return;

      const labelText = `${percent.toFixed(1)}%`;

      const centroid = labelLineStartArc.centroid(d);
      const outerCentroid = outerArc.centroid(d);
      const midAngle = (d.startAngle + d.endAngle) / 2;
      const direction = midAngle < Math.PI ? 1 : -1;

      if (percent > 5) {
        group
          .append('text')
          .attr('transform', `translate(${centroid})`)
          .attr('text-anchor', 'middle')
          .attr('alignment-baseline', 'middle')
          .text(labelText)
          .style('font-size', '12px')
          .style('fill', '#000')
          .style('font-weight', 'bold');
      } else {
        smallLabelCount++;
        const xDirection = smallLabelCount % 2 === 0 ? 1 : -1;

        const labelPos = [
          outerCentroid[0] + 50 * xDirection,
          outerCentroid[1],
        ];

        group
          .append('polyline')
          .attr(
            'points',
            [centroid, outerCentroid, labelPos]
              .map((p) => p.join(','))
              .join(' ')
          )
          .attr('stroke', '#000')
          .attr('fill', 'none')
          .attr('stroke-width', 1);

        const textPos = [labelPos[0] + 5 * xDirection, labelPos[1] + 2];
        group
          .append('text')
          .attr('transform', `translate(${textPos})`)
          .attr('text-anchor', xDirection === 1 ? 'start' : 'end')
          .attr('alignment-baseline', 'middle')
          .attr('dy', '0.35em')
          .text(labelText)
          .style('font-size', '12px')
          .style('fill', '#000')
          .style('font-weight', 'bold');
      }
    });

    // Wrap SVG and legend in a flex column (chart on top, legend below)
    const wrapper = d3.select(container);
    wrapper.style('display', 'flex')
      .style('flex-direction', 'column')
      .style('align-items', 'center')
      .style('justify-content', 'center')
      .style('gap', '5px')
      .style('margin-left', '0px');

    const legend = wrapper
      .append('div')
      .attr('class', 'd3-legend')
      .style('display', 'flex')
      .style('flex-direction', 'row')
      .style('flex-wrap', 'wrap')
      .style('justify-content', 'center')
      .style('gap', isMobile ? '8px' : '15px')
      .style('margin-left', '0px');

    data.forEach((d) => {
      const item = legend
        .append('div')
        .style('display', 'flex')
        .style('align-items', 'center')
        .style('margin', '0 8px');

      item
        .append('div')
        .style('width', isMobile ? '10px' : '12px')
        .style('height', isMobile ? '10px' : '12px')
        .style('background-color', d.color)
        .style('margin-right', '6px')
        .style('border-radius', '50%');

      item
        .append('span')
        .text(d.label)
        .style('font-size', isMobile ? '11px' : '13px')
        .style('color', '#333');
    });
  }
}